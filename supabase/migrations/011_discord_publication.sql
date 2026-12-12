begin;

alter table public.events
  add column discord_channel_id text,
  add column discord_message_id text,
  add column discord_publish_claim uuid,
  add constraint agenda_discord_ids check (
    (discord_channel_id is null or discord_channel_id ~ '^[0-9]{17,20}$')
    and (discord_message_id is null or (discord_channel_id is not null and discord_message_id ~ '^[0-9]{17,20}$'))
    and (discord_publish_claim is null or (discord_channel_id is not null and discord_message_id is null))
  );

-- El rol de servicio de esta instalación carece de SELECT y UPDATE sobre events.
-- La Edge Function usa la sesión del publicador para leer la actividad.
grant select (id, status, schedule_state, coordination_status,
              discord_channel_id, discord_message_id, discord_publish_claim)
on public.events to service_role;
grant update (discord_channel_id, discord_message_id, discord_publish_claim)
on public.events to service_role;

create function public.agenda_guard_discord_publication()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.discord_channel_id is not null or new.discord_message_id is not null or new.discord_publish_claim is not null then
        raise exception 'La publicación de Discord se gestiona desde la función de servidor';
      end if;
    elsif (new.discord_channel_id, new.discord_message_id, new.discord_publish_claim)
          is distinct from (old.discord_channel_id, old.discord_message_id, old.discord_publish_claim) then
      raise exception 'La publicación de Discord se gestiona desde la función de servidor';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.agenda_guard_discord_publication() from public, anon, authenticated;
create trigger agenda_guard_discord_publication before insert or update on public.events
for each row execute function public.agenda_guard_discord_publication();

commit;
