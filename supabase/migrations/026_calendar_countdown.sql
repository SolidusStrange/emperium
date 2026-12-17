begin;

create table public.calendar_countdown (
  id boolean primary key default true check (id),
  image_path text,
  ends_at timestamptz,
  revision uuid not null default gen_random_uuid(),
  check ((image_path is null) = (ends_at is null)),
  check (image_path is null or image_path ~ '^[0-9a-f-]{36}\.webp$'),
  check (ends_at is null or isfinite(ends_at))
);

insert into public.calendar_countdown default values;
alter table public.calendar_countdown enable row level security;
revoke all on public.calendar_countdown from public, anon, authenticated;
grant select, update (image_path, ends_at, revision) on public.calendar_countdown to authenticated;

create policy calendar_countdown_read on public.calendar_countdown for select to authenticated
using (public.is_approved_member());
create policy calendar_countdown_admin on public.calendar_countdown for update to authenticated
using (public.is_approved_member() and public.is_admin())
with check (public.is_approved_member() and public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('calendar-countdown', 'calendar-countdown', false, 2097152, array['image/webp']);

create policy calendar_countdown_image_read on storage.objects for select to authenticated
using (
  bucket_id = 'calendar-countdown' and public.is_approved_member()
  and (public.is_admin() or exists (
    select 1 from public.calendar_countdown where image_path = storage.objects.name
  ))
);

create policy calendar_countdown_image_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'calendar-countdown' and public.is_approved_member() and public.is_admin()
  and name ~ '^[0-9a-f-]{36}\.webp$'
);

create policy calendar_countdown_image_remove on storage.objects for delete to authenticated
using (
  bucket_id = 'calendar-countdown' and public.is_approved_member() and public.is_admin()
  and not exists (select 1 from public.calendar_countdown where image_path = storage.objects.name)
);

commit;
