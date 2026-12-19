begin;

alter table public.events add column genres text[]
  check (cardinality(genres) <= 20 and char_length(array_to_string(genres, ',')) <= 600);

alter table public.recommendations add column genres text[]
  check (cardinality(genres) <= 20 and char_length(array_to_string(genres, ',')) <= 600);
grant insert (genres), update (genres) on public.recommendations to authenticated;

commit;
