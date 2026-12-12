-- Migración 008: RPC segura para configurar lugar, quorum y cierre de votación
-- durante la coordinación de eventos aprobados sin fecha definitiva.
-- Permite al creador del evento o a un administrador actualizar únicamente esos
-- campos de coordinación, alineado con finalize_event_date_voting().

create or replace function public.update_event_coordination_settings(
  p_event_id uuid,
  p_location text default null,
  p_quorum integer default 2,
  p_voting_closes_at timestamptz default null
)
returns void
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_created_by uuid;
  v_status text;
  v_schedule_state text;
  v_existing_closes_at timestamptz;
  v_clean_location text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión para configurar la coordinación';
  end if;

  if not public.is_admin() and not public.is_approved_member() then
    raise exception 'Tu cuenta no está habilitada para participar en la comunidad';
  end if;

  select
    e.created_by,
    e.status,
    e.schedule_state,
    e.voting_closes_at
  into
    v_created_by,
    v_status,
    v_schedule_state,
    v_existing_closes_at
  from public.events e
  where e.id = p_event_id
  for update;

  if not found then
    raise exception 'No existe la actividad indicada';
  end if;

  if auth.uid() is distinct from v_created_by and not public.is_admin() then
    raise exception 'Solo el creador de la propuesta o un administrador puede configurar la coordinación';
  end if;

  if v_status <> 'approved' or v_schedule_state <> 'unscheduled' then
    raise exception 'Solo se puede configurar la coordinación de actividades aprobadas sin fecha definitiva';
  end if;

  if p_quorum is null or p_quorum < 1 or p_quorum > 100 then
    raise exception 'El quorum debe ser un número entero entre 1 y 100';
  end if;

  v_clean_location := nullif(btrim(coalesce(p_location, '')), '');
  if v_clean_location is not null and char_length(v_clean_location) > 200 then
    raise exception 'El lugar no puede superar los 200 caracteres';
  end if;

  if p_voting_closes_at is not null
     and p_voting_closes_at is distinct from v_existing_closes_at
     and p_voting_closes_at <= now() then
    raise exception 'La fecha de cierre de votación debe ser posterior al momento actual';
  end if;

  update public.events
     set location = v_clean_location,
         quorum = p_quorum,
         voting_closes_at = p_voting_closes_at,
         updated_at = now()
   where id = p_event_id;
end;
$function$;

revoke all on function public.update_event_coordination_settings(uuid, text, integer, timestamptz) from public;
grant execute on function public.update_event_coordination_settings(uuid, text, integer, timestamptz) to authenticated;
