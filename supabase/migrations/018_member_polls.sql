begin;

create table public.poll_rounds (
  id uuid primary key default gen_random_uuid(),
  closed_at timestamptz
);

create table public.poll_settings (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  round_id uuid references public.poll_rounds(id)
);

insert into public.poll_settings default values;

create table public.member_polls (
  id uuid primary key default gen_random_uuid(),
  round_id uuid not null references public.poll_rounds(id),
  title text not null check (char_length(title) between 1 and 120),
  allow_multiple boolean not null,
  created_at timestamptz not null default now()
);

create index member_polls_round_idx on public.member_polls(round_id, created_at);

create table public.member_poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.member_polls(id),
  label text not null check (char_length(label) between 1 and 100),
  position integer not null,
  vote_count integer check (vote_count >= 0),
  unique (poll_id, position),
  unique (poll_id, id)
);

create table public.member_poll_votes (
  poll_id uuid not null,
  option_id uuid not null,
  voter_id uuid not null,
  primary key (poll_id, voter_id, option_id),
  foreign key (poll_id, option_id) references public.member_poll_options(poll_id, id)
);

create index member_poll_votes_option_idx on public.member_poll_votes(option_id);

alter table public.poll_rounds enable row level security;
alter table public.poll_settings enable row level security;
alter table public.member_polls enable row level security;
alter table public.member_poll_options enable row level security;
alter table public.member_poll_votes enable row level security;
revoke all on public.poll_rounds, public.poll_settings, public.member_polls,
  public.member_poll_options, public.member_poll_votes from public, anon, authenticated;

create function public.can_use_member_polls()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_approved_member() and exists (
    select 1 from public.profiles where id = auth.uid() and not must_change_password
  );
$$;

create function public.member_polls_available()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_use_member_polls() and (
    select enabled from public.poll_settings where singleton
  );
$$;

create function public.member_poll_board()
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
    'options', (select jsonb_agg(jsonb_build_object(
      'id', o.id, 'label', o.label,
      'votes', case when v_closed is not null then o.vote_count else null end
    ) order by o.position) from public.member_poll_options o where o.poll_id = p.id),
    'myOptions', coalesce((select jsonb_agg(v.option_id) from public.member_poll_votes v
      where v.poll_id = p.id and v.voter_id = auth.uid()), '[]'::jsonb)
  ) order by p.created_at, p.id), '[]'::jsonb) into v_polls
  from public.member_polls p where p.round_id = v_round;

  return jsonb_build_object('enabled', v_enabled, 'roundId', v_round, 'closedAt', v_closed, 'polls', v_polls);
end;
$$;

create function public.manage_member_poll_round(p_action text, p_round_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_setting public.poll_settings%rowtype;
  v_closed timestamptz;
  v_round uuid;
begin
  if not public.can_use_member_polls() or not public.is_admin() then
    raise exception 'Solo un administrador puede gestionar la votación';
  end if;

  select * into v_setting from public.poll_settings where singleton for update;
  if p_round_id is distinct from v_setting.round_id then
    raise exception 'La ronda cambió. Actualiza la página';
  end if;
  select closed_at into v_closed from public.poll_rounds where id = v_setting.round_id;

  case p_action
    when 'enable' then
      v_round := v_setting.round_id;
      if v_round is null then
        insert into public.poll_rounds default values returning id into v_round;
      end if;
      update public.poll_settings set enabled = true, round_id = v_round where singleton;
    when 'disable' then
      update public.poll_settings set enabled = false where singleton;
    when 'close' then
      if not v_setting.enabled or v_setting.round_id is null or v_closed is not null then
        raise exception 'La ronda debe estar abierta para cerrarla';
      end if;
      update public.member_poll_options o set vote_count = (
        select count(*) from public.member_poll_votes v where v.option_id = o.id
      ) from public.member_polls p
      where p.id = o.poll_id and p.round_id = v_setting.round_id;
      update public.poll_rounds set closed_at = clock_timestamp() where id = v_setting.round_id;
    when 'new' then
      if v_closed is null then raise exception 'Cierra la ronda actual antes de iniciar otra'; end if;
      insert into public.poll_rounds default values returning id into v_round;
      update public.poll_settings set enabled = true, round_id = v_round where singleton;
    else
      raise exception 'Acción de votación inválida';
  end case;
end;
$$;

create function public.create_member_poll(p_round_id uuid, p_title text, p_options text[], p_allow_multiple boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_setting public.poll_settings%rowtype;
  v_id uuid;
begin
  if not public.can_use_member_polls() then
    raise exception 'Solo los miembros activos pueden crear postulaciones';
  end if;
  select * into v_setting from public.poll_settings where singleton for update;
  if not v_setting.enabled or v_setting.round_id is null or v_setting.round_id is distinct from p_round_id
     or exists (select 1 from public.poll_rounds where id = p_round_id and closed_at is not null) then
    raise exception 'La ronda ya no está abierta';
  end if;
  if coalesce(char_length(btrim(p_title)), 0) not between 1 and 120
     or coalesce(cardinality(p_options), 0) not between 2 and 20 or p_allow_multiple is null
     or exists (select 1 from unnest(p_options) o(label) where coalesce(char_length(btrim(o.label)), 0) not between 1 and 100) then
    raise exception 'Ingresa un título y entre 2 y 20 opciones válidas';
  end if;
  if (select count(distinct lower(btrim(o.label))) from unnest(p_options) o(label)) <> cardinality(p_options) then
    raise exception 'Las opciones deben ser distintas';
  end if;

  insert into public.member_polls(round_id, title, allow_multiple)
  values (p_round_id, btrim(p_title), p_allow_multiple) returning id into v_id;
  insert into public.member_poll_options(poll_id, label, position)
  select v_id, btrim(o.label), o.position from unnest(p_options) with ordinality o(label, position);
  return v_id;
end;
$$;

create function public.vote_member_poll(p_poll_id uuid, p_option_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_setting public.poll_settings%rowtype;
  v_poll public.member_polls%rowtype;
  v_count integer := coalesce(cardinality(p_option_ids), 0);
begin
  if not public.can_use_member_polls() then
    raise exception 'Solo los miembros activos pueden votar';
  end if;
  select * into v_setting from public.poll_settings where singleton for update;
  select * into v_poll from public.member_polls where id = p_poll_id;
  if not found or not v_setting.enabled or v_poll.round_id is distinct from v_setting.round_id
     or exists (select 1 from public.poll_rounds where id = v_poll.round_id and closed_at is not null) then
    raise exception 'La ronda ya no está abierta';
  end if;
  if (not v_poll.allow_multiple and v_count > 1) or v_count > 20
     or v_count <> (select count(*) from public.member_poll_options
       where poll_id = p_poll_id and id = any(p_option_ids)) then
    raise exception 'Elige opciones válidas para esta postulación';
  end if;

  delete from public.member_poll_votes where poll_id = p_poll_id and voter_id = auth.uid();
  insert into public.member_poll_votes(poll_id, option_id, voter_id)
  select p_poll_id, o.id, auth.uid() from unnest(p_option_ids) o(id);
end;
$$;

revoke all on function public.can_use_member_polls() from public, anon, authenticated;
revoke all on function public.member_polls_available(), public.member_poll_board(), public.manage_member_poll_round(text, uuid),
  public.create_member_poll(uuid, text, text[], boolean), public.vote_member_poll(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.member_polls_available(), public.member_poll_board(), public.manage_member_poll_round(text, uuid),
  public.create_member_poll(uuid, text, text[], boolean), public.vote_member_poll(uuid, uuid[]) to authenticated;

commit;
