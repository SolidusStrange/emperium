begin;

create table public.date_vote_discord_notices (
  option_id uuid primary key references public.event_date_options(id) on delete cascade,
  discord_message_id text check (discord_message_id ~ '^[0-9]{17,20}$')
);

alter table public.date_vote_discord_notices enable row level security;
revoke all on public.date_vote_discord_notices from public, anon, authenticated, service_role;
grant select, insert, delete on public.date_vote_discord_notices to service_role;
grant update (discord_message_id) on public.date_vote_discord_notices to service_role;

commit;
