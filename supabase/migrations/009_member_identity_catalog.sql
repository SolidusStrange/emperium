begin;

-- El color ya existe. Conserva los tonos asignados y completa perfiles sin color.
-- Tras los ocho tonos base, se amplía la paleta con combinaciones RGB pastel.
create function public.agenda_member_palette()
returns text[]
language sql
immutable
set search_path to ''
as $$
  select array['#B9A7E8', '#8FBCE6', '#8FC8B5', '#E9B58D',
               '#D99FB7', '#D9C681', '#A7B6C9', '#B6C69A']
         || array(
           select '#' || r || g || b
           from unnest(array['95','A7','B9','CB','DD','EF']) with ordinality red(r, ri)
           cross join unnest(array['95','A7','B9','CB','DD','EF']) with ordinality green(g, gi)
           cross join unnest(array['95','A7','B9','CB','DD','EF']) with ordinality blue(b, bi)
           where greatest(ri, gi, bi) >= 4 and greatest(ri, gi, bi) - least(ri, gi, bi) >= 2
           order by (ri * 71 + gi * 31 + bi * 13) % 101, ri, gi, bi
         );
$$;

-- La instalación existente ya llama a esta función al insertar o cambiar color.
create or replace function public.assign_profile_color()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_palette text[] := public.agenda_member_palette();
begin
  if tg_op = 'UPDATE' then
    if new.color is not null and new.color is not distinct from old.color then
      return new;
    end if;
  end if;

  if new.color is not null and upper(new.color) = any(v_palette) then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.color is not null then
    raise exception 'Selecciona un color de la paleta de Agenda Social';
  end if;

  perform pg_advisory_xact_lock(621845, 1);
  select tone into new.color
  from unnest(v_palette) with ordinality as palette(tone, position)
  where not exists (select 1 from public.profiles p where lower(p.color) = lower(tone))
  order by position limit 1;

  if new.color is null then
    raise exception 'Se agotaron los colores únicos de la paleta';
  end if;
  return new;
end;
$$;

update public.profiles set color = null where color is null;

revoke all on function public.assign_profile_color() from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('member-avatars', 'member-avatars', false, 524288, array['image/webp','image/jpeg','image/png'])
on conflict (id) do nothing;

create policy agenda_avatar_read on storage.objects for select to authenticated
using (bucket_id = 'member-avatars' and public.is_approved_member() and (
  (storage.foldername(name))[1] = auth.uid()::text
  or exists (select 1 from public.profiles p where p.avatar_path = storage.objects.name)
));

create policy agenda_avatar_upload on storage.objects for insert to authenticated
with check (bucket_id = 'member-avatars'
  and name ~ ('^' || auth.uid()::text || '/[a-f0-9-]{36}\.(webp|jpg|png)$')
  and public.is_approved_member()
);

create policy agenda_avatar_delete_unused on storage.objects for delete to authenticated
using (bucket_id = 'member-avatars' and (storage.foldername(name))[1] = auth.uid()::text
  and exists (
    select 1 from public.profiles p where p.id = auth.uid()
    and p.membership_status = 'approved' and not p.must_change_password and p.avatar_path is distinct from storage.objects.name
  )
);

create function public.agenda_validate_avatar_path()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.avatar_path is not distinct from old.avatar_path then return new; end if;
  if auth.uid() is distinct from new.id
     or old.membership_status <> 'approved' or old.must_change_password then
    raise exception 'Solo puedes cambiar el avatar de tu perfil habilitado';
  end if;
  if new.avatar_path is not null and (
    new.avatar_path !~ ('^' || new.id::text || '/[a-f0-9-]{36}\.(webp|jpg|png)$')
    or not exists (
      select 1 from storage.objects o where o.bucket_id = 'member-avatars' and o.name = new.avatar_path
    )
  ) then
    raise exception 'El avatar indicado no pertenece a tu perfil';
  end if;
  return new;
end;
$$;

revoke all on function public.agenda_validate_avatar_path() from public, anon, authenticated;
create trigger agenda_validate_avatar_path before update of avatar_path on public.profiles
for each row execute function public.agenda_validate_avatar_path();

alter table public.events
  add column catalog_metadata jsonb,
  add column catalog_image_url text,
  add constraint agenda_event_catalog_metadata check (
    (catalog_metadata is null and catalog_image_url is null)
    or (
      catalog_metadata is not null and jsonb_typeof(catalog_metadata) = 'object'
      and octet_length(catalog_metadata::text) <= 6000
      and coalesce(catalog_metadata->>'externalId', '') ~ '^[0-9]{1,12}$'
      and (
        (category = 'movie' and coalesce(catalog_metadata->>'provider', '') = 'tmdb'
          and (catalog_image_url is null or catalog_image_url ~ '^https://image\.tmdb\.org/t/p/(w185|w500|w780)/[a-zA-Z0-9_.-]+$'))
        or (category = 'game' and coalesce(catalog_metadata->>'provider', '') = 'steam'
          and (catalog_image_url is null or catalog_image_url ~ '^https://((shared|cdn)\.(akamai|fastly|cloudflare)\.steamstatic\.com|(shared|cdn)\.steamstatic\.com)/(store_item_assets/steam/)?apps/[0-9]+/[a-zA-Z0-9_./-]+$'))
      )
      and (catalog_image_url is null or char_length(catalog_image_url) <= 500)
    )
  );

commit;
