begin;

-- La fila queda en preparación mientras se sube una portada. La publicación
-- se completa en una sola transacción y solo la puede finalizar su autor.
create function public.agenda_publish_proposal(p_event_id uuid, p_cover_path text default null)
returns void
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_status text;
  v_cover_path text;
begin
  if not public.is_approved_member() then
    raise exception 'Solo los miembros activos pueden publicar sugerencias';
  end if;

  select e.status, e.cover_path into v_status, v_cover_path
  from public.events e
  where e.id = p_event_id and e.created_by = auth.uid()
    and e.schedule_state = 'unscheduled'
  for update;

  if not found then
    raise exception 'No se encontró tu propuesta pendiente';
  end if;

  -- Permite confirmar la misma publicación si se perdió la respuesta inicial.
  if v_status = 'approved' and v_cover_path is not distinct from p_cover_path then
    return;
  end if;
  if v_status <> 'pending_approval' then
    raise exception 'La propuesta ya cambió de estado';
  end if;

  if p_cover_path is not null and (
    p_cover_path !~ ('^' || auth.uid()::text || '/' || p_event_id::text || '/cover-[a-zA-Z0-9-]+\.(webp|jpg|png)$')
    or not exists (
      select 1 from storage.objects o where o.bucket_id = 'event-covers' and o.name = p_cover_path
    )
  ) then
    raise exception 'No se encontró la portada de esta sugerencia';
  end if;

  update public.events
  set status = 'approved', cover_path = p_cover_path
  where id = p_event_id;
end;
$$;

-- La programación directa solo actúa sobre propuestas visibles en la bandeja.
-- El cambio de horario cierra las alternativas abiertas y conserva sus votos.
create function public.agenda_schedule_proposal(
  p_event_id uuid, p_starts_at timestamptz, p_ends_at timestamptz, p_location text default null
)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_location text := nullif(btrim(p_location), '');
begin
  if not public.is_approved_member() then
    raise exception 'Solo los miembros activos pueden programar sugerencias';
  end if;
  if p_starts_at is null or p_ends_at is null
     or not pg_catalog.isfinite(p_starts_at) or not pg_catalog.isfinite(p_ends_at)
     or p_ends_at <= p_starts_at then
    raise exception 'Indica una fecha y un intervalo válidos';
  end if;
  if char_length(v_location) > 200 then
    raise exception 'El lugar no puede superar los 200 caracteres';
  end if;
  if p_starts_at <= statement_timestamp() then
    if public.is_admin() and p_ends_at <= statement_timestamp() then
      return public.agenda_admin_schedule_movie(p_event_id, p_starts_at, p_ends_at, v_location);
    end if;
    raise exception 'Elige una hora futura para programar esta sugerencia';
  end if;

  update public.events
  set starts_at = p_starts_at, ends_at = p_ends_at, location = v_location,
      schedule_state = 'scheduled', coordination_status = 'finalized', voting_closes_at = null
  where id = p_event_id and status = 'approved' and schedule_state = 'unscheduled';

  if not found then
    raise exception 'La sugerencia ya no está disponible en la bandeja';
  end if;
  return 'approved';
end;
$$;

-- Retira la propuesta de la bandeja y conserva el registro y su portada.
create function public.agenda_remove_proposal(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not public.is_approved_member() then
    raise exception 'Solo los miembros activos pueden eliminar sugerencias de la bandeja';
  end if;

  update public.events set status = 'cancelled'
  where id = p_event_id and status = 'approved' and schedule_state = 'unscheduled';

  if not found then
    raise exception 'La sugerencia ya no está disponible en la bandeja';
  end if;
end;
$$;

revoke all on function public.agenda_publish_proposal(uuid,text),
  public.agenda_schedule_proposal(uuid,timestamptz,timestamptz,text),
  public.agenda_remove_proposal(uuid) from public, anon;
grant execute on function public.agenda_publish_proposal(uuid,text),
  public.agenda_schedule_proposal(uuid,timestamptz,timestamptz,text),
  public.agenda_remove_proposal(uuid) to authenticated;

-- Publica las sugerencias que esperaban moderación al migrar.
update public.events set status = 'approved'
where status = 'pending_approval' and schedule_state = 'unscheduled';

commit;
