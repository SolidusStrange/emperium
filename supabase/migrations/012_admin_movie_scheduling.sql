begin;

-- El flujo por votación conserva la exigencia de que el inicio sea futuro.
-- Una sesión administrativa solo puede guardar una fecha pasada por la RPC,
-- que registra la película como vista si el horario completo ya terminó.
create or replace function public.agenda_guard_scheduled_date()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if new.schedule_state <> 'scheduled' or
     (new.schedule_state, new.starts_at, new.ends_at) is not distinct from
     (old.schedule_state, old.starts_at, old.ends_at) then
    return new;
  end if;

  if new.starts_at is null or new.ends_at is null
     or not pg_catalog.isfinite(new.starts_at) or not pg_catalog.isfinite(new.ends_at)
     or new.ends_at <= new.starts_at then
    raise exception 'Selecciona un intervalo válido para la película';
  end if;

  if new.starts_at <= statement_timestamp() and not (
    current_user in ('postgres', 'supabase_admin') and public.is_admin()
    and old.schedule_state = 'unscheduled' and old.status = 'approved'
    and new.category = 'movie' and new.status = 'completed'
    and new.ends_at <= statement_timestamp()
  ) then
    raise exception 'El inicio debe ser futuro o corresponder a una película ya terminada';
  end if;
  return new;
end;
$$;

create function public.agenda_admin_schedule_movie(
  p_event_id uuid, p_starts_at timestamptz, p_ends_at timestamptz, p_location text
)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_status text;
  v_location text := nullif(btrim(p_location), '');
begin
  if not public.is_admin() then
    raise exception 'Solo una cuenta administradora activa puede programar directamente';
  end if;
  if p_starts_at is null or p_ends_at is null
     or not pg_catalog.isfinite(p_starts_at) or not pg_catalog.isfinite(p_ends_at)
     or p_ends_at <= p_starts_at then
    raise exception 'El término debe ser posterior al inicio';
  end if;
  if char_length(v_location) > 200 then
    raise exception 'El lugar no puede superar los 200 caracteres';
  end if;
  if p_starts_at <= statement_timestamp() and p_ends_at > statement_timestamp() then
    raise exception 'El horario ya comenzó. Elige un intervalo que ya haya terminado o una fecha futura';
  end if;
  v_status := case when p_ends_at <= statement_timestamp() then 'completed' else 'approved' end;

  update public.events
  set starts_at = p_starts_at, ends_at = p_ends_at, location = v_location,
      schedule_state = 'scheduled', coordination_status = 'finalized',
      voting_closes_at = null, status = v_status
  where id = p_event_id and category = 'movie' and status = 'approved' and schedule_state = 'unscheduled';

  if not found then
    raise exception 'La película debe estar aprobada y pendiente de programación';
  end if;
  return v_status;
end;
$$;

create function public.agenda_admin_set_movie_watched(p_event_id uuid, p_watched boolean)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_event public.events%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Solo una cuenta administradora activa puede cambiar este estado';
  end if;

  select e.* into v_event from public.events e
  where e.id = p_event_id and e.category = 'movie' and e.schedule_state = 'scheduled'
    and e.status in ('approved', 'completed')
  for update;

  if not found or p_watched is null then
    raise exception 'La película debe estar programada';
  end if;
  if p_watched and v_event.ends_at > statement_timestamp() then
    raise exception 'La función debe haber terminado antes de marcar la película como vista';
  end if;
  if p_watched then
    update public.events set status = 'completed'
    where id = p_event_id and status <> 'completed';
  elsif v_event.status = 'completed' then
    update public.events set status = 'approved' where id = p_event_id;
    -- La regla de moderación vuelve a sellar una aprobación; conserva la original.
    if v_event.approved_at is not null then
      update public.events set approved_by = v_event.approved_by, approved_at = v_event.approved_at
      where id = p_event_id;
    end if;
  end if;
end;
$$;

revoke all on function public.agenda_admin_schedule_movie(uuid,timestamptz,timestamptz,text),
  public.agenda_admin_set_movie_watched(uuid,boolean) from public, anon;
grant execute on function public.agenda_admin_schedule_movie(uuid,timestamptz,timestamptz,text),
  public.agenda_admin_set_movie_watched(uuid,boolean) to authenticated;

commit;
