begin;

alter table public.recommendations
  add column author_rating numeric,
  add constraint recommendations_author_rating_check check (
    author_rating between 1 and 10 and author_rating = trunc(author_rating, 1)
  );

grant insert (author_rating), update (author_rating) on public.recommendations to authenticated;

commit;
