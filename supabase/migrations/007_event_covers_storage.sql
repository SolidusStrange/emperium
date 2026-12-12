-- Migración 007: Bucket privado y políticas RLS para portadas de propuestas/eventos.
-- Ejecutar una sola vez en Supabase SQL Editor después de las migraciones 001-006.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'event-covers',
  'event-covers',
  false,
  2097152,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "event_covers_select_authorized" on storage.objects;
create policy "event_covers_select_authorized"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'event-covers'
  and (
    public.is_admin()
    or (
      public.is_approved_member()
      and (
        (storage.foldername(name))[1] = (auth.uid())::text
        or exists (
          select 1
          from public.events e
          where e.cover_path = storage.objects.name
            and (
              e.status = any (array['approved'::text, 'cancelled'::text, 'completed'::text])
              or e.created_by = auth.uid()
            )
        )
      )
    )
  )
);

drop policy if exists "event_covers_insert_approved_member" on storage.objects;
create policy "event_covers_insert_approved_member"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'event-covers'
  and (
    public.is_admin()
    or public.is_approved_member()
  )
  and (storage.foldername(name))[1] = (auth.uid())::text
  and exists (
    select 1
    from public.events e
    where e.id::text = (storage.foldername(name))[2]
      and e.created_by = auth.uid()
      and (
        e.status = 'pending_approval'
        or public.is_admin()
      )
  )
);

drop policy if exists "event_covers_delete_own_or_admin" on storage.objects;
create policy "event_covers_delete_own_or_admin"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'event-covers'
  and (
    public.is_admin()
    or (
      public.is_approved_member()
      and (storage.foldername(name))[1] = (auth.uid())::text
      and (
        not exists (
          select 1
          from public.events e
          where e.cover_path = storage.objects.name
        )
        or exists (
          select 1
          from public.events e
          where e.cover_path = storage.objects.name
            and e.created_by = auth.uid()
            and e.status = any (array['pending_approval'::text, 'rejected'::text])
        )
      )
    )
  )
);
