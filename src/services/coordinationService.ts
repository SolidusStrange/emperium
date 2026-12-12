/*
 * Servicio de coordinación de fechas, votaciones (event_date_options, date_option_votes),
 * cierre atómico (finalize_event_date_voting) y asistencia definitiva (event_responses).
 * Todas las operaciones respetan RLS y validan permisos en Supabase.
 */

import { EVENT_LOCATION_MAX_LENGTH } from '../lib/eventHelpers'
import { supabase } from '../lib/supabase'
import type {
  DateOptionVote,
  DateVoteResponse,
  EventAttendanceResponse,
  EventDateOption,
  EventResponseItem,
} from '../types/calendar'

interface RawDateOptionRow {
  id: string
  event_id: string
  starts_at: string
  ends_at: string
  proposed_by: string | null
  status: 'open' | 'selected' | 'closed'
  created_at: string
  date_option_votes: DateOptionVote[] | null
}

// Carga todas las alternativas de fecha (abiertas, ganadoras y cerradas) con sus votos
// para conservar el historial completo sin borrar rondas anteriores.
export async function loadEventDateOptions(
  eventId: string,
): Promise<EventDateOption[]> {
  const { data, error } = await supabase
    .from('event_date_options')
    .select(
      `
      id,
      event_id,
      starts_at,
      ends_at,
      proposed_by,
      status,
      created_at,
      date_option_votes (
        id,
        option_id,
        user_id,
        response,
        created_at,
        updated_at
      )
    `,
    )
    .eq('event_id', eventId)
    .order('starts_at', { ascending: true })

  if (error) {
    throw new Error(`No se pudieron cargar las alternativas de fecha: ${error.message}`)
  }

  return ((data ?? []) as RawDateOptionRow[]).map((row) => ({
    id: row.id,
    event_id: row.event_id,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    proposed_by: row.proposed_by,
    status: row.status,
    created_at: row.created_at,
    votes: row.date_option_votes ?? [],
  }))
}

// Actualiza lugar, quorum y fecha de cierre de votación mediante RPC segura
// (valida en servidor que el llamante sea el creador o un administrador).
export async function updateCoordinationSettings(input: {
  eventId: string
  location: string
  quorum: number
  votingClosesAt: string | null
}): Promise<void> {
  const cleanLocation = input.location.trim()
  if (cleanLocation.length > EVENT_LOCATION_MAX_LENGTH) {
    throw new Error(
      `El lugar no puede superar los ${EVENT_LOCATION_MAX_LENGTH} caracteres.`,
    )
  }

  if (!Number.isInteger(input.quorum) || input.quorum < 1 || input.quorum > 100) {
    throw new Error('El quorum debe ser un número entero entre 1 y 100.')
  }

  const { error } = await supabase.rpc('update_event_coordination_settings', {
    p_event_id: input.eventId,
    p_location: cleanLocation || null,
    p_quorum: input.quorum,
    p_voting_closes_at: input.votingClosesAt,
  })

  if (error) {
    throw new Error(`No se pudo guardar la configuración: ${error.message}`)
  }
}

// Agrega una alternativa de fecha a event_date_options.
// El trigger event_date_options_mark_voting cambia coordination_status a 'voting'.
export async function addEventDateOption(input: {
  eventId: string
  startsAt: string
  endsAt: string
}): Promise<void> {
  const startDate = new Date(input.startsAt)
  const endDate = new Date(input.endsAt)
  if (
    Number.isNaN(startDate.getTime()) ||
    Number.isNaN(endDate.getTime()) ||
    endDate <= startDate
  ) {
    throw new Error('La hora de término debe ser posterior a la hora de inicio.')
  }

  if (startDate.getTime() <= Date.now()) {
    throw new Error('El horario de inicio debe quedar en el futuro.')
  }

  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('Tu sesión no es válida. Inicia sesión nuevamente.')
  }

  const { error } = await supabase.from('event_date_options').insert({
    event_id: input.eventId,
    starts_at: startDate.toISOString(),
    ends_at: endDate.toISOString(),
    proposed_by: authData.user.id,
    status: 'open',
  })

  if (error) {
    if (error.code === '23505') {
      throw new Error(
        'Ese mismo horario ya existe (abierto o en una ronda anterior) para esta actividad. Elige otra fecha u hora.',
      )
    }
    throw new Error(`No se pudo agregar la alternativa de fecha: ${error.message}`)
  }
}

// Elimina únicamente una alternativa abierta cuando el creador de la opción o un admin lo solicita.
// Las opciones cerradas o seleccionadas nunca se eliminan desde la UI para conservar el historial.
export async function deleteOpenDateOption(optionId: string): Promise<void> {
  const { error } = await supabase
    .from('event_date_options')
    .delete()
    .eq('id', optionId)
    .eq('status', 'open')

  if (error) {
    throw new Error(`No se pudo eliminar la alternativa: ${error.message}`)
  }
}

// Registra o actualiza el voto del usuario actual para una alternativa abierta.
export async function upsertDateOptionVote(input: {
  optionId: string
  response: DateVoteResponse
}): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('Tu sesión no es válida. Inicia sesión nuevamente.')
  }

  const { error } = await supabase.from('date_option_votes').upsert(
    {
      option_id: input.optionId,
      user_id: authData.user.id,
      response: input.response,
    },
    { onConflict: 'option_id,user_id' },
  )

  if (error) {
    throw new Error(`No se pudo guardar tu voto: ${error.message}`)
  }
}

// Retira el voto propio de una alternativa abierta.
export async function removeDateOptionVote(optionId: string): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('Tu sesión no es válida. Inicia sesión nuevamente.')
  }

  const { data, error } = await supabase
    .from('date_option_votes')
    .delete()
    .eq('option_id', optionId)
    .eq('user_id', authData.user.id)
    .select('id')
    .maybeSingle()

  if (!error && !data) throw new Error('El voto ya no se puede retirar. Actualiza la votación.')
  if (error) {
    throw new Error(`No se pudo retirar tu voto: ${error.message}`)
  }
}

export async function archiveExpiredDateOptions(eventId: string): Promise<number> {
  const { data, error } = await supabase.rpc('agenda_archive_expired_options', { p_event_id: eventId })
  if (error) throw new Error(error.message)
  return typeof data === 'number' ? data : 0
}

export interface FinalizeVotingResult {
  outcome: 'finalized' | 'no_quorum'
  selectedOptionId: string | null
}

// Cierra la votación en el servidor mediante finalize_event_date_voting().
// Si ninguna opción alcanza quorum, devuelve outcome='no_quorum' y selectedOptionId=null.
// Si hay empate entre las más votadas y selectedOptionId es null, la RPC lanza error
// para que el creador o administrador seleccione explícitamente la ganadora.
export async function finalizeEventDateVoting(input: {
  eventId: string
  selectedOptionId?: string | null
}): Promise<FinalizeVotingResult> {
  const { data, error } = await supabase.rpc('finalize_event_date_voting', {
    p_event_id: input.eventId,
    p_selected_option_id: input.selectedOptionId ?? null,
  })

  if (error) {
    throw new Error(error.message)
  }

  const winningId = typeof data === 'string' && data.length > 0 ? data : null
  return {
    outcome: winningId ? 'finalized' : 'no_quorum',
    selectedOptionId: winningId,
  }
}

// Carga respuestas de asistencia definitiva (event_responses) de un evento programado.
export async function loadEventResponses(
  eventId: string,
): Promise<EventResponseItem[]> {
  const { data, error } = await supabase
    .from('event_responses')
    .select('id, event_id, user_id, response, created_at, updated_at')
    .eq('event_id', eventId)
    .order('updated_at', { ascending: false })

  if (error) {
    throw new Error(`No se pudo cargar la asistencia confirmada: ${error.message}`)
  }

  return (data ?? []) as EventResponseItem[]
}

// Registra o actualiza la asistencia definitiva del usuario actual en event_responses.
export async function upsertEventResponse(input: {
  eventId: string
  response: EventAttendanceResponse
}): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('Tu sesión no es válida. Inicia sesión nuevamente.')
  }

  const { error } = await supabase.from('event_responses').upsert(
    {
      event_id: input.eventId,
      user_id: authData.user.id,
      response: input.response,
    },
    { onConflict: 'event_id,user_id' },
  )

  if (error) {
    throw new Error(`No se pudo registrar tu asistencia: ${error.message}`)
  }
}

export async function removeEventResponse(eventId: string): Promise<void> {
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('Tu sesión no es válida. Inicia sesión nuevamente.')
  }

  const { error } = await supabase
    .from('event_responses')
    .delete()
    .eq('event_id', eventId)
    .eq('user_id', authData.user.id)

  if (error) {
    throw new Error(`No se pudo quitar tu respuesta de asistencia: ${error.message}`)
  }
}


export async function forceMovieSchedule(input: {
  eventId: string
  startsAt: string
  endsAt: string
  location: string
}): Promise<'approved' | 'completed'> {
  const { data, error } = await supabase.rpc('agenda_admin_schedule_movie', {
    p_event_id: input.eventId,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_location: input.location,
  })
  if (error) throw new Error(error.message)
  return data === 'completed' ? 'completed' : 'approved'
}

export async function setMovieWatched(eventId: string, watched: boolean) {
  const { error } = await supabase.rpc('agenda_admin_set_movie_watched', {
    p_event_id: eventId,
    p_watched: watched,
  })
  if (error) throw new Error(error.message)
}
