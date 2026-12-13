begin;

alter table public.events
  add column season_number integer,
  add constraint events_season_check check (
    season_number is null or (category in ('series', 'anime') and season_number > 0)
  ),
  drop constraint agenda_event_catalog_metadata,
  add constraint agenda_event_catalog_metadata check (
    (catalog_metadata is null and catalog_image_url is null)
    or (
      catalog_metadata is not null and jsonb_typeof(catalog_metadata) = 'object'
      and octet_length(catalog_metadata::text) <= 6000
      and coalesce(catalog_metadata->>'externalId', '') ~ '^[0-9]{1,12}$'
      and (
        (category in ('movie', 'series', 'anime') and coalesce(catalog_metadata->>'provider', '') = 'tmdb'
          and (catalog_image_url is null or catalog_image_url ~ '^https://image\.tmdb\.org/t/p/(w185|w500|w780)/[a-zA-Z0-9_.-]+$'))
        or (category = 'game' and coalesce(catalog_metadata->>'provider', '') = 'steam'
          and (catalog_image_url is null or catalog_image_url ~ '^https://((shared|cdn)\.(akamai|fastly|cloudflare)\.steamstatic\.com|(shared|cdn)\.steamstatic\.com)/(store_item_assets/steam/)?apps/[0-9]+/[a-zA-Z0-9_./-]+$'))
      )
      and (catalog_image_url is null or char_length(catalog_image_url) <= 500)
    )
  );

commit;
