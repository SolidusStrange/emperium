begin;

create table public.monthly_movie_assignments (
  event_id uuid primary key references public.events(id) on delete cascade,
  month_start date not null check (extract(day from month_start) = 1),
  member_id uuid not null references public.profiles(id) on delete cascade,
  unique (month_start, member_id)
);
alter table public.monthly_movie_assignments enable row level security;
revoke all on public.monthly_movie_assignments from public, anon, authenticated;
grant select on public.monthly_movie_assignments to authenticated;
create policy monthly_movie_assignment_read on public.monthly_movie_assignments for select to authenticated
using (public.is_approved_member());

create function public.agenda_edit_pending_proposal(p_event_id uuid, p_changes jsonb, p_monthly_member_id uuid)
returns void
language plpgsql security definer
set search_path to ''
as $$
declare
  v_event public.events%rowtype;
  v_admin boolean := public.is_admin();
  v_category text := p_changes->>'category';
  v_title text := btrim(p_changes->>'title');
  v_description text := btrim(p_changes->>'description');
  v_url text := nullif(btrim(p_changes->>'external_url'), '');
  v_cover text := p_changes->>'cover_path';
  v_month date := date_trunc('month', statement_timestamp() at time zone 'America/Santiago')::date;
begin
  if not public.can_use_movie_gacha() then raise exception 'Debes ser miembro activo'; end if;
  select * into v_event from public.events where id = p_event_id
    and status = 'approved' and schedule_state = 'unscheduled' for update;
  if not found then raise exception 'La sugerencia ya no está pendiente'; end if;
  if not v_admin and v_event.created_by is distinct from auth.uid() then
    raise exception 'Solo el autor o un administrador puede editar la sugerencia';
  end if;
  if char_length(coalesce(v_title, '')) not between 1 and 150
    or (coalesce(v_description, '') is distinct from coalesce(btrim(v_event.description), '')
      and char_length(coalesce(v_description, '')) not between 5 and 1000)
    or (v_url is not null and (char_length(v_url) > 500 or v_url !~* '^https?://[^[:space:]]+$')) then
    raise exception 'Revisa el título, la descripción o el enlace';
  end if;
  if v_cover is not null and v_cover is distinct from v_event.cover_path and (
    v_cover !~ ('^' || auth.uid()::text || '/' || p_event_id::text || '/cover-[a-zA-Z0-9-]+\.(webp|jpg|png)$')
    or not exists (select 1 from storage.objects where bucket_id = 'event-covers' and name = v_cover)
  ) then raise exception 'No se encontró la portada'; end if;
  if v_category is distinct from 'movie' and (p_monthly_member_id is not null or (
    not v_admin and exists (select 1 from public.monthly_movie_assignments where event_id = p_event_id)
  )) then raise exception 'La elección del miembro del mes debe seguir siendo una película'; end if;
  if v_category is distinct from v_event.category and exists (
    select 1 from public.movie_gacha_pool p join public.movie_gacha_rounds r on r.id = p.round_id
    where p.movie_id = p_event_id and r.status = 'open' and r.starts_at > statement_timestamp()
  ) then raise exception 'Espera a que termine el gacha para cambiar la categoría'; end if;

  if v_admin and p_monthly_member_id is not null and not exists (
    select 1 from public.profiles where id = p_monthly_member_id and membership_status = 'approved' and not must_change_password
  ) then raise exception 'Elige un miembro activo'; end if;

  update public.events set title = v_title, description = v_description, category = v_category,
    external_url = v_url, cover_path = v_cover,
    genres = array(select jsonb_array_elements_text(p_changes->'genres')),
    season_number = (p_changes->>'season_number')::integer,
    episode_number = (p_changes->>'episode_number')::integer,
    episode_total = (p_changes->>'episode_total')::integer,
    catalog_metadata = nullif(p_changes->'catalog_metadata', 'null'::jsonb),
    catalog_image_url = p_changes->>'catalog_image_url'
  where id = p_event_id;

  if v_admin then
    delete from public.monthly_movie_assignments where event_id = p_event_id and member_id is distinct from p_monthly_member_id;
    if p_monthly_member_id is not null and not exists (
        select 1 from public.monthly_movie_assignments where event_id = p_event_id and member_id = p_monthly_member_id
    ) then
      insert into public.monthly_movie_assignments(event_id, month_start, member_id)
      values (p_event_id, v_month, p_monthly_member_id)
      on conflict (month_start, member_id) do update set event_id = excluded.event_id;
    end if;
  end if;
end;
$$;
revoke all on function public.agenda_edit_pending_proposal(uuid,jsonb,uuid) from public, anon, authenticated;
grant execute on function public.agenda_edit_pending_proposal(uuid,jsonb,uuid) to authenticated;

create policy event_covers_insert_pending_editor on storage.objects for insert to authenticated
with check (
  bucket_id = 'event-covers' and public.is_approved_member()
  and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.events e where e.id::text = (storage.foldername(name))[2]
      and e.status = 'approved' and e.schedule_state = 'unscheduled'
      and (e.created_by = auth.uid() or public.is_admin())
  )
);

commit;
