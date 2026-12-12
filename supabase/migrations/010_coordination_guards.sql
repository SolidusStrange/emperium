begin;

-- Se conserva is_approved_member(), que también exige el cambio de contraseña.
create function public.agenda_vote_is_open(p_option_id uuid)
returns boolean
language sql
stable
set search_path to ''
as $$
  select public.is_approved_member() and exists (
    select 1 from public.event_date_options o
    join public.events e on e.id = o.event_id
    where o.id = p_option_id and o.status = 'open'
      and e.status = 'approved' and e.schedule_state = 'unscheduled'
      and e.coordination_status = 'voting' and o.starts_at > statement_timestamp()
      and (e.voting_closes_at is null or e.voting_closes_at > statement_timestamp())
  );
$$;

revoke all on function public.agenda_vote_is_open(uuid) from public, anon;
grant execute on function public.agenda_vote_is_open(uuid) to authenticated;

create policy agenda_open_vote_insert on public.date_option_votes
as restrictive for insert to authenticated
with check (user_id = auth.uid() and public.agenda_vote_is_open(option_id));

create policy agenda_open_vote_update on public.date_option_votes
as restrictive for update to authenticated
using (user_id = auth.uid() and public.agenda_vote_is_open(option_id))
with check (user_id = auth.uid() and public.agenda_vote_is_open(option_id));

create policy agenda_open_vote_delete on public.date_option_votes
as restrictive for delete to authenticated
using (user_id = auth.uid() and public.agenda_vote_is_open(option_id));

create policy agenda_future_option_insert on public.event_date_options
as restrictive for insert to authenticated
with check (
  starts_at > statement_timestamp()
);

create policy agenda_open_option_delete on public.event_date_options
as restrictive for delete to authenticated
using (status = 'open');

-- Las fechas ya carecen de permiso UPDATE en la sesión del cliente.
-- Impide reescribir la identidad de un voto por UPDATE directo.
create function public.agenda_guard_coordination_update()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if current_user in ('authenticated', 'anon')
     and (new.id, new.option_id, new.user_id, new.created_at)
         is distinct from (old.id, old.option_id, old.user_id, old.created_at) then
    raise exception 'Solo puedes cambiar la respuesta del voto';
  end if;
  return new;
end;
$$;

revoke all on function public.agenda_guard_coordination_update() from public, anon, authenticated;
create trigger agenda_guard_date_vote before update on public.date_option_votes
for each row execute function public.agenda_guard_coordination_update();

-- Archiva alternativas vencidas sin borrar sus votos. Serializa esta acción
-- con la configuración de coordinación mediante un bloqueo sobre la actividad.
create function public.agenda_archive_expired_options(p_event_id uuid)
returns integer
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_creator uuid;
  v_count integer;
begin
  if not public.is_approved_member() then
    raise exception 'Tu cuenta no está habilitada para coordinar esta actividad';
  end if;

  select e.created_by into v_creator
  from public.events e
  where e.id = p_event_id and e.status = 'approved' and e.schedule_state = 'unscheduled'
  for update;

  if not found or (v_creator is distinct from auth.uid() and not public.is_admin()) then
    raise exception 'Solo el creador o un administrador puede archivar alternativas de una actividad sin programar';
  end if;

  update public.event_date_options o
  set status = 'closed'
  where o.event_id = p_event_id and o.status = 'open' and o.starts_at <= statement_timestamp();
  get diagnostics v_count = row_count;
  if v_count > 0 and not exists (
    select 1 from public.event_date_options o where o.event_id = p_event_id and o.status = 'open'
  ) then
    update public.events
    set coordination_status = 'not_started', voting_closes_at = null
    where id = p_event_id and coordination_status = 'voting';
  end if;
  return v_count;
end;
$$;

revoke all on function public.agenda_archive_expired_options(uuid) from public, anon;
grant execute on function public.agenda_archive_expired_options(uuid) to authenticated;

-- La RPC de finalización sigue eligiendo y conservando alternativas. Una fecha
-- vencida no se puede convertir en horario definitivo en una transacción nueva.
create function public.agenda_guard_scheduled_date()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.schedule_state = 'scheduled' and
     (new.schedule_state, new.starts_at, new.ends_at) is distinct from
     (old.schedule_state, old.starts_at, old.ends_at) and
     (new.starts_at is null or new.ends_at is null or new.starts_at <= statement_timestamp() or new.ends_at <= new.starts_at) then
    raise exception 'El horario definitivo debe comenzar en el futuro. Revisa las alternativas vencidas';
  end if;
  return new;
end;
$$;

revoke all on function public.agenda_guard_scheduled_date() from public, anon, authenticated;
create trigger agenda_guard_scheduled_date before update of schedule_state, starts_at, ends_at on public.events
for each row execute function public.agenda_guard_scheduled_date();

commit;
