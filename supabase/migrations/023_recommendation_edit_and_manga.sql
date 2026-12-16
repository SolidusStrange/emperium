begin;

alter table public.recommendations
  drop constraint recommendations_category_check,
  add constraint recommendations_category_check check (category in ('movie', 'series', 'anime', 'manga', 'game', 'outing', 'meal', 'other')),
  drop constraint recommendations_check,
  add constraint recommendations_cover_url_check check (
    char_length(cover_url) <= 500 and (
      (category in ('movie', 'series', 'anime') and cover_url ~ '^https://image\.tmdb\.org/t/p/(w185|w500|w780)/[a-zA-Z0-9_.-]+$')
      or (category = 'manga' and cover_url ~ '^https://cdn\.myanimelist\.net/images/[a-zA-Z0-9_./-]+$')
      or (category = 'game' and cover_url ~ '^https://((shared|cdn)\.(akamai|fastly|cloudflare)\.steamstatic\.com|(shared|cdn)\.steamstatic\.com)/(store_item_assets/steam/)?apps/[0-9]+/[a-zA-Z0-9_./-]+$')
    )
  );

grant update (category, title, description, reason, external_url, cover_url), delete on public.recommendations to authenticated;

create policy recommendations_edit_own on public.recommendations for update to authenticated
using (public.is_approved_member() and created_by = auth.uid())
with check (public.is_approved_member() and created_by = auth.uid());

create policy recommendations_delete_own on public.recommendations for delete to authenticated
using (public.is_approved_member() and created_by = auth.uid());

commit;
