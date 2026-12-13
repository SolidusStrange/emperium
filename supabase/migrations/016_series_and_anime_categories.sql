begin;

alter table public.events
  drop constraint events_category_check,
  add constraint events_category_check
    check (category in ('movie', 'series', 'anime', 'game', 'outing', 'meal', 'other')),
  add column episode_number integer,
  add column episode_total integer,
  add constraint events_episode_check check (
    (episode_number is null and episode_total is null)
    or (
      category in ('series', 'anime')
      and episode_number is not null
      and episode_number > 0
      and (episode_total is null or episode_total >= episode_number)
    )
  );

commit;
