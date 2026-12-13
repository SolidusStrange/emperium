begin;

alter table public.event_ratings
  alter column rating type numeric,
  add column comment text,
  add constraint event_ratings_rating_precision check (rating = trunc(rating, 1)),
  add constraint event_ratings_comment_length check (char_length(comment) <= 1000);

create table public.site_suggestions (
  id uuid primary key default gen_random_uuid(),
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  body text not null check (char_length(body) <= 1000 and body ~ '[^[:space:]]'),
  completed boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create index site_suggestions_created_by_idx on public.site_suggestions(created_by);
alter table public.site_suggestions enable row level security;
revoke all on table public.site_suggestions from public, anon, authenticated;
grant select, insert (body), update (completed) on table public.site_suggestions to authenticated;

create policy site_suggestions_select_members on public.site_suggestions
for select to authenticated using (public.is_approved_member());

create policy site_suggestions_insert_members on public.site_suggestions
for insert to authenticated with check (
  public.is_approved_member() and created_by = auth.uid() and not completed
);

create policy site_suggestions_complete_admin on public.site_suggestions
for update to authenticated
using (public.is_approved_member() and public.is_admin() and not completed)
with check (public.is_approved_member() and public.is_admin() and completed);

create function public.agenda_stamp_suggestion_completion()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  new.completed_at := statement_timestamp();
  return new;
end;
$$;

revoke all on function public.agenda_stamp_suggestion_completion() from public, anon, authenticated;
create trigger site_suggestions_stamp_completion before update of completed on public.site_suggestions
for each row when (new.completed and not old.completed)
execute function public.agenda_stamp_suggestion_completion();

commit;
