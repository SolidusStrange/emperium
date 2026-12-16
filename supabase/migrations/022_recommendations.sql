begin;

create table public.recommendations (
  id uuid primary key default gen_random_uuid(),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  category text not null check (category in ('movie', 'series', 'anime', 'game', 'outing', 'meal', 'other')),
  title text not null check (char_length(btrim(title)) between 1 and 150),
  description text not null check (char_length(btrim(description)) between 1 and 1000),
  reason text not null check (char_length(btrim(reason)) between 1 and 1000),
  external_url text check (char_length(external_url) <= 500 and external_url ~ '^https?://'),
  cover_url text check (
    char_length(cover_url) <= 500 and (
      (category in ('movie', 'series', 'anime') and cover_url ~ '^https://image\.tmdb\.org/t/p/(w185|w500|w780)/[a-zA-Z0-9_.-]+$')
      or (category = 'game' and cover_url ~ '^https://((shared|cdn)\.(akamai|fastly|cloudflare)\.steamstatic\.com|(shared|cdn)\.steamstatic\.com)/(store_item_assets/steam/)?apps/[0-9]+/[a-zA-Z0-9_./-]+$')
    )
  )
);

create index recommendations_feed_idx on public.recommendations (created_at desc, id desc);
create index recommendations_creator_idx on public.recommendations (created_by);

create table public.recommendation_votes (
  recommendation_id uuid not null references public.recommendations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  vote text not null check (vote in ('like', 'dislike')),
  primary key (recommendation_id, user_id)
);

create index recommendation_votes_user_idx on public.recommendation_votes (user_id);

alter table public.recommendations enable row level security;
alter table public.recommendation_votes enable row level security;
revoke all on public.recommendations, public.recommendation_votes from public, anon, authenticated;
grant select, insert (category, title, description, reason, external_url, cover_url) on public.recommendations to authenticated;
grant select, delete, insert, update on public.recommendation_votes to authenticated;

create policy recommendations_read on public.recommendations for select to authenticated
using (public.is_approved_member());
create policy recommendations_create on public.recommendations for insert to authenticated
with check (public.is_approved_member() and created_by = auth.uid());

create policy recommendation_votes_read on public.recommendation_votes for select to authenticated
using (public.is_approved_member());
create policy recommendation_votes_create on public.recommendation_votes for insert to authenticated
with check (public.is_approved_member() and user_id = auth.uid());
create policy recommendation_votes_change on public.recommendation_votes for update to authenticated
using (public.is_approved_member() and user_id = auth.uid())
with check (public.is_approved_member() and user_id = auth.uid());
create policy recommendation_votes_remove on public.recommendation_votes for delete to authenticated
using (public.is_approved_member() and user_id = auth.uid());

create function public.agenda_keep_recommendation_vote_identity()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if (new.recommendation_id, new.user_id) is distinct from (old.recommendation_id, old.user_id) then
    raise exception 'Solo puedes cambiar el voto de esta recomendación';
  end if;
  return new;
end;
$$;

revoke all on function public.agenda_keep_recommendation_vote_identity() from public, anon, authenticated;
create trigger recommendation_votes_keep_identity before update on public.recommendation_votes
for each row execute function public.agenda_keep_recommendation_vote_identity();

commit;
