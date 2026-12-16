begin;

alter table public.events
  add column scheduled_by uuid references public.profiles(id) on delete set null;

create index events_scheduled_by_idx on public.events(scheduled_by);

-- Guarda quién programó directamente o cerró la votación. La autoría de
-- una fecha votada sigue en event_date_options.proposed_by.
create function public.agenda_record_scheduler()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if tg_op = 'INSERT' or new.schedule_state is distinct from old.schedule_state then
    new.scheduled_by := case when new.schedule_state = 'scheduled' then auth.uid() end;
  elsif current_user in ('authenticated', 'anon') then
    new.scheduled_by := old.scheduled_by;
  end if;
  return new;
end;
$$;

revoke all on function public.agenda_record_scheduler() from public, anon, authenticated;
create trigger agenda_record_scheduler
before insert or update of schedule_state, scheduled_by on public.events
for each row execute function public.agenda_record_scheduler();

commit;
