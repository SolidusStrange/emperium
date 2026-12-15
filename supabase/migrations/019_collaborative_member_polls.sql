begin;

create function public.is_member_poll_url(p_url text)
returns boolean language sql immutable set search_path = '' as $$
  select p_url is null or (
    char_length(p_url) <= 2000 and strpos(p_url, chr(92)) = 0
    and p_url !~ '[[:space:][:cntrl:]]'
    and p_url ~* '^https?://[^/?#@]+([/?#].*)?$'
  );
$$;

alter table public.member_polls
  add column external_url text check (public.is_member_poll_url(external_url)),
  add column revision integer not null default 0;
alter table public.member_poll_options
  add column external_url text check (public.is_member_poll_url(external_url));

create table public.member_poll_edits (
  poll_id uuid not null references public.member_polls(id) on delete cascade,
  revision integer not null,
  editor_id uuid not null,
  editor_name text not null,
  edited_at timestamptz not null default clock_timestamp(),
  changes text[] not null,
  primary key (poll_id, revision)
);

alter table public.member_poll_edits enable row level security;
revoke all on public.member_poll_edits from public, anon, authenticated;

create or replace function public.member_poll_board()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_enabled boolean;
  v_round uuid;
  v_closed timestamptz;
  v_polls jsonb;
begin
  if not public.can_use_member_polls() then
    raise exception 'Solo los miembros activos pueden acceder a las votaciones';
  end if;

  select s.enabled, s.round_id, r.closed_at into v_enabled, v_round, v_closed
  from public.poll_settings s left join public.poll_rounds r on r.id = s.round_id;

  if not v_enabled and not public.is_admin() then
    return jsonb_build_object('enabled', false, 'roundId', null, 'closedAt', null, 'polls', '[]'::jsonb);
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'title', p.title, 'allowMultiple', p.allow_multiple,
    'url', p.external_url, 'revision', p.revision,
    'lastEdit', (select jsonb_build_object('editor', e.editor_name, 'at', e.edited_at)
      from public.member_poll_edits e where e.poll_id = p.id and e.revision = p.revision),
    'options', (select jsonb_agg(jsonb_build_object(
      'id', o.id, 'label', o.label, 'url', o.external_url,
      'votes', case when v_closed is not null then o.vote_count else null end
    ) order by o.position) from public.member_poll_options o where o.poll_id = p.id),
    'myOptions', coalesce((select jsonb_agg(v.option_id) from public.member_poll_votes v
      where v.poll_id = p.id and v.voter_id = auth.uid()), '[]'::jsonb)
  ) order by p.created_at, p.id), '[]'::jsonb) into v_polls
  from public.member_polls p where p.round_id = v_round;

  return jsonb_build_object('enabled', v_enabled, 'roundId', v_round, 'closedAt', v_closed, 'polls', v_polls);
end;
$$;

create function public.save_member_poll(
  p_round_id uuid, p_poll_id uuid, p_revision integer, p_title text, p_url text,
  p_options jsonb, p_allow_multiple boolean
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_setting public.poll_settings%rowtype;
  v_poll public.member_polls%rowtype;
  v_old public.member_poll_options%rowtype;
  v_item record;
  v_count integer;
  v_title text := btrim(p_title);
  v_url text := nullif(btrim(p_url), '');
  v_label text;
  v_option_url text;
  v_position integer;
  v_id uuid;
  v_changes text[] := '{}';
begin
  if not public.can_use_member_polls() then
    raise exception 'Solo los miembros activos pueden editar postulaciones';
  end if;
  select * into v_setting from public.poll_settings where singleton for update;
  if not v_setting.enabled or v_setting.round_id is null or v_setting.round_id is distinct from p_round_id
     or exists (select 1 from public.poll_rounds where id = p_round_id and closed_at is not null) then
    raise exception 'La ronda ya no está abierta';
  end if;
  if jsonb_typeof(p_options) is distinct from 'array' then
    raise exception 'Ingresa entre 2 y 20 opciones';
  end if;
  v_count := jsonb_array_length(p_options);
  if coalesce(char_length(v_title), 0) not between 1 and 120 or v_count not between 2 and 20
     or p_allow_multiple is null or exists (
       select 1 from jsonb_to_recordset(p_options) o(label text)
       where coalesce(char_length(btrim(o.label)), 0) not between 1 and 100
     ) then
    raise exception 'Ingresa un título y entre 2 y 20 opciones válidas';
  end if;
  if v_count <> (select count(distinct lower(btrim(o.label))) from jsonb_to_recordset(p_options) o(label text)) then
    raise exception 'Las opciones deben ser distintas';
  end if;
  if not public.is_member_poll_url(v_url) or exists (
    select 1 from jsonb_to_recordset(p_options) o(url text)
    where not public.is_member_poll_url(nullif(btrim(o.url), ''))
  ) then
    raise exception 'Ingresa enlaces válidos que comiencen con http:// o https://';
  end if;

  if p_poll_id is null then
    v_id := public.create_member_poll(p_round_id, v_title, array(
      select item->>'label' from jsonb_array_elements(p_options) with ordinality o(item, position) order by position
    ), p_allow_multiple);
    update public.member_polls set external_url = v_url where id = v_id;
    update public.member_poll_options o set external_url = nullif(btrim(input.item->>'url'), '')
    from jsonb_array_elements(p_options) with ordinality input(item, position)
    where o.poll_id = v_id and o.position = input.position;
    return v_id;
  end if;

  select * into v_poll from public.member_polls where id = p_poll_id and round_id = p_round_id;
  if not found then raise exception 'La postulación ya no está disponible'; end if;
  if p_revision is distinct from v_poll.revision then
    raise exception 'Alguien editó esta postulación. Abre el editor de nuevo para revisar los cambios';
  end if;
  if p_allow_multiple is distinct from v_poll.allow_multiple then
    raise exception 'La modalidad se define al crear la postulación';
  end if;

  -- Las opciones existentes conservan su identificador, su posición y sus votos.
  if exists (
    select 1
    from jsonb_to_recordset(p_options) o(id uuid)
    where o.id is not null
    group by o.id
    having count(*) <> 1 or not exists (
      select 1 from public.member_poll_options where poll_id = p_poll_id and id = o.id
    )
  ) or exists (
    select 1 from public.member_poll_options existing where existing.poll_id = p_poll_id
    and not exists (select 1 from jsonb_to_recordset(p_options) o(id uuid) where o.id = existing.id)
  ) then
    raise exception 'Incluye todas las opciones existentes una sola vez';
  end if;

  if v_title is distinct from v_poll.title then
    v_changes := array_append(v_changes, format('Título: «%s» → «%s»', v_poll.title, v_title));
  end if;
  if v_url is distinct from v_poll.external_url then
    v_changes := array_append(v_changes, 'Se actualizó el enlace de la postulación.');
  end if;

  select max(position) into v_position from public.member_poll_options where poll_id = p_poll_id;
  for v_item in
    select (item->>'id')::uuid as id, item->>'label' as label, item->>'url' as url
    from jsonb_array_elements(p_options) with ordinality o(item, position) order by position
  loop
    v_label := btrim(v_item.label);
    v_option_url := nullif(btrim(v_item.url), '');
    if v_item.id is null then
      v_position := v_position + 1;
      insert into public.member_poll_options(poll_id, label, position, external_url)
      values (p_poll_id, v_label, v_position, v_option_url);
      v_changes := array_append(v_changes, format('Se agregó la opción «%s».', v_label));
    else
      select * into v_old from public.member_poll_options where poll_id = p_poll_id and id = v_item.id;
      if (v_label, v_option_url) is distinct from (v_old.label, v_old.external_url) then
        update public.member_poll_options set label = v_label, external_url = v_option_url
        where id = v_item.id and poll_id = p_poll_id;
        if v_label is distinct from v_old.label then
          v_changes := array_append(v_changes, format('Opción: «%s» → «%s»', v_old.label, v_label));
        end if;
        if v_option_url is distinct from v_old.external_url then
          v_changes := array_append(v_changes, format('Se actualizó el enlace de «%s».', v_label));
        end if;
      end if;
    end if;
  end loop;

  if cardinality(v_changes) > 0 then
    update public.member_polls set title = v_title, external_url = v_url, revision = revision + 1 where id = p_poll_id;
    insert into public.member_poll_edits(poll_id, revision, editor_id, editor_name, changes)
    select p_poll_id, v_poll.revision + 1, id, coalesce(nullif(btrim(display_name), ''), 'Miembro'), v_changes
    from public.profiles where id = auth.uid();
  end if;
  return p_poll_id;
end;
$$;

create function public.member_poll_history(p_poll_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_use_member_polls() or not exists (
    select 1 from public.member_polls p join public.poll_settings s on s.round_id = p.round_id
    where p.id = p_poll_id and (s.enabled or public.is_admin())
  ) then
    raise exception 'El historial no está disponible';
  end if;

  return (select coalesce(jsonb_agg(jsonb_build_object(
    'revision', e.revision, 'editor', e.editor_name, 'at', e.edited_at, 'changes', e.changes
  ) order by e.revision desc), '[]'::jsonb) from public.member_poll_edits e where e.poll_id = p_poll_id);
end;
$$;

create function public.vote_member_poll_reviewed(p_poll_id uuid, p_option_ids uuid[], p_revision integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_use_member_polls() then
    raise exception 'Solo los miembros activos pueden votar';
  end if;
  perform 1 from public.poll_settings where singleton for update;
  if not exists (select 1 from public.member_polls where id = p_poll_id and revision = p_revision) then
    raise exception 'La postulación cambió. Revisa las opciones antes de votar';
  end if;
  perform public.vote_member_poll(p_poll_id, p_option_ids);
end;
$$;

revoke all on function public.is_member_poll_url(text), public.save_member_poll(uuid, uuid, integer, text, text, jsonb, boolean),
  public.member_poll_history(uuid), public.vote_member_poll_reviewed(uuid, uuid[], integer) from public, anon, authenticated;
grant execute on function public.save_member_poll(uuid, uuid, integer, text, text, jsonb, boolean),
  public.member_poll_history(uuid), public.vote_member_poll_reviewed(uuid, uuid[], integer) to authenticated;

notify pgrst, 'reload schema';
commit;
