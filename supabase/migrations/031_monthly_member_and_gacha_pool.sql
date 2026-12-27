begin;

create or replace function public.start_movie_gacha(p_starts_at timestamptz, p_duration integer)
returns uuid
language plpgsql security definer
set search_path to ''
as $$
declare
  v_round_id uuid;
begin
  if not public.can_use_movie_gacha() then
    raise exception 'Solo los miembros activos pueden abrir un gacha';
  end if;
  if p_starts_at is null or not isfinite(p_starts_at) or p_starts_at <= clock_timestamp()
    or p_duration is null or p_duration not between 15 and 720 then
    raise exception 'Indica una fecha futura y una duración de 15 a 720 minutos';
  end if;
  update public.movie_gacha_rounds set status = 'failed'
  where status = 'open' and starts_at <= clock_timestamp();

  insert into public.movie_gacha_rounds(created_by, host_name, starts_at, ends_at)
  select id, display_name, p_starts_at, p_starts_at + make_interval(mins => p_duration)
  from public.profiles where id = auth.uid()
  returning id into v_round_id;

  insert into public.movie_gacha_pool(round_id, movie_id)
  select v_round_id, id from public.events
  where category = 'movie' and status = 'approved' and schedule_state = 'unscheduled'
  order by random() limit 5;
  if not found then raise exception 'No hay películas pendientes para sortear'; end if;
  return v_round_id;
exception when unique_violation then
  raise exception 'Ya hay un gacha abierto. Vuelve a cargarlo para participar';
end;
$$;

create table public.calendar_monthly_members (
  month_start date primary key check (extract(day from month_start) = 1),
  member_id uuid references public.profiles(id) on delete set null,
  image_path text unique check (image_path ~ '^[0-9a-f-]{36}\.webp$'),
  picked_event_id uuid unique references public.events(id) on delete set null,
  used_at timestamptz,
  revision uuid not null default gen_random_uuid()
);

alter table public.calendar_monthly_members enable row level security;
revoke all on public.calendar_monthly_members from public, anon, authenticated;
grant select on public.calendar_monthly_members to authenticated;
create policy monthly_member_read on public.calendar_monthly_members for select to authenticated
using (public.is_approved_member());

create function public.save_calendar_monthly_member(p_month date, p_member_id uuid, p_image_path text, p_revision uuid)
returns public.calendar_monthly_members
language plpgsql security definer
set search_path to ''
as $$
declare
  v_result public.calendar_monthly_members%rowtype;
begin
  if not public.can_use_movie_gacha() or not public.is_admin() then
    raise exception 'Solo un administrador puede editar el miembro del mes';
  end if;
  if p_month is distinct from date_trunc('month', clock_timestamp() at time zone 'America/Santiago')::date then
    raise exception 'El mes cambió. Vuelve a abrir el editor';
  end if;
  if not exists (select 1 from public.profiles
      where id = p_member_id and membership_status = 'approved' and not must_change_password) then
    raise exception 'Elige un miembro activo';
  end if;
  if p_image_path is not null and not exists (
      select 1 from storage.objects where bucket_id = 'calendar-monthly-member' and name = p_image_path
    ) then
    raise exception 'No se encontró la imagen';
  end if;

  if p_revision is null then
    insert into public.calendar_monthly_members(month_start, member_id, image_path)
    values (p_month, p_member_id, p_image_path)
    on conflict (month_start) do nothing
    returning * into v_result;
  else
    update public.calendar_monthly_members
    set member_id = p_member_id, image_path = p_image_path, revision = gen_random_uuid()
    where month_start = p_month and revision = p_revision
    returning * into v_result;
  end if;
  if not found then raise exception 'Otro administrador hizo un cambio. Vuelve a abrir el editor'; end if;
  return v_result;
end;
$$;

create function public.schedule_monthly_member_movie(p_event_id uuid, p_starts_at timestamptz, p_duration integer)
returns void
language plpgsql security definer
set search_path to ''
as $$
declare
  v_month date := date_trunc('month', clock_timestamp() at time zone 'America/Santiago')::date;
  v_settings public.calendar_monthly_members%rowtype;
  v_location text;
begin
  if not public.can_use_movie_gacha() then
    raise exception 'Solo los miembros activos pueden programar una película';
  end if;
  select * into v_settings from public.calendar_monthly_members where month_start = v_month for update;
  if not found or v_settings.member_id is distinct from auth.uid() then
    raise exception 'Esta elección corresponde al miembro del mes';
  end if;
  if v_settings.used_at is not null then raise exception 'Ya se utilizó la elección de este mes'; end if;
  if p_starts_at is null or not isfinite(p_starts_at) or p_starts_at <= clock_timestamp()
    or p_duration is null or p_duration not between 15 and 720 then
    raise exception 'Indica una fecha futura y una duración de 15 a 720 minutos';
  end if;
  select location into v_location from public.events
  where id = p_event_id and category = 'movie' and status = 'approved' and schedule_state = 'unscheduled'
  for update;
  if not found then raise exception 'La película ya no está pendiente'; end if;
  if p_starts_at <= clock_timestamp() then raise exception 'Elige una hora futura'; end if;
  perform public.agenda_schedule_proposal(
    p_event_id, p_starts_at, p_starts_at + make_interval(mins => p_duration), v_location
  );
  update public.calendar_monthly_members set picked_event_id = p_event_id, used_at = clock_timestamp()
  where month_start = v_month;
end;
$$;

revoke all on function public.save_calendar_monthly_member(date,uuid,text,uuid),
  public.schedule_monthly_member_movie(uuid,timestamptz,integer) from public, anon, authenticated;
grant execute on function public.save_calendar_monthly_member(date,uuid,text,uuid),
  public.schedule_monthly_member_movie(uuid,timestamptz,integer) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('calendar-monthly-member', 'calendar-monthly-member', false, 2097152, array['image/webp']);

create policy monthly_member_image_read on storage.objects for select to authenticated
using (
  bucket_id = 'calendar-monthly-member' and public.is_approved_member()
  and (public.is_admin() or exists (
    select 1 from public.calendar_monthly_members where image_path = storage.objects.name
  ))
);

create policy monthly_member_image_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'calendar-monthly-member' and public.is_approved_member() and public.is_admin()
  and name ~ '^[0-9a-f-]{36}\.webp$'
);

create policy monthly_member_image_remove on storage.objects for delete to authenticated
using (
  bucket_id = 'calendar-monthly-member' and public.is_approved_member() and public.is_admin()
  and not exists (select 1 from public.calendar_monthly_members where image_path = storage.objects.name)
);

commit;
