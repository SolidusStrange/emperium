/*
 * Acceso a datos del calendario. Todas las consultas utilizan el cliente
 * público autenticado y quedan sujetas a las políticas RLS de Supabase.
 */

import { supabase } from '../lib/supabase'
import { resolveCoverUrls, eventCoverUrl } from './proposalService'
import { resolveMemberAvatars } from './memberService'
import type {
  AvailabilitySlot,
  BacklogEvent,
  CalendarData,
  CalendarMember,
  ScheduledEvent,
} from '../types/calendar'

function throwIfError(error: { message: string } | null, operation: string) {
  if (error) {
    throw new Error(`${operation}: ${error.message}`)
  }
}

const SCHEDULED_FIELDS =
  'id, title, status, description, category, cover_path, catalog_metadata, catalog_image_url, external_url, location, quorum, starts_at, ends_at, created_by, coordination_status, discord_message_id'

// Carga miembros activos, disponibilidad, eventos programados y bandeja de pendientes
// dentro del rango visible del calendario.
export async function loadCalendarData(
  rangeStart: string,
  rangeEnd: string,
): Promise<CalendarData> {
  const [membersResult, availabilityResult, scheduledResult, backlogResult, watchedResult] =
    await Promise.all([
      supabase
        .from('profiles')
        .select('id, display_name, avatar_url, avatar_path, color, role')
        .eq('membership_status', 'approved')
        .eq('must_change_password', false)
        .order('display_name', { ascending: true }),
      supabase
        .from('availability_slots')
        .select('id, user_id, starts_at, ends_at, note, created_at, updated_at')
        .lt('starts_at', rangeEnd)
        .gt('ends_at', rangeStart)
        .order('starts_at', { ascending: true }),
      supabase
        .from('events')
        .select(SCHEDULED_FIELDS)
        .eq('status', 'approved')
        .eq('schedule_state', 'scheduled')
        .lt('starts_at', rangeEnd)
        .gt('ends_at', rangeStart)
        .order('starts_at', { ascending: true }),
      supabase
        .from('events')
        .select(
          'id, title, description, category, cover_path, catalog_metadata, catalog_image_url, external_url, location, quorum, coordination_status, voting_closes_at, created_by, created_at',
        )
        .eq('status', 'approved')
        .eq('schedule_state', 'unscheduled')
        .order('created_at', { ascending: false }),
      supabase
        .from('events').select(SCHEDULED_FIELDS)
        .eq('category', 'movie').eq('status', 'completed').eq('schedule_state', 'scheduled')
        .order('starts_at', { ascending: false }),
    ])

  throwIfError(membersResult.error, 'No se pudieron cargar los miembros')
  throwIfError(availabilityResult.error, 'No se pudo cargar la disponibilidad')
  throwIfError(scheduledResult.error, 'No se pudieron cargar los eventos')
  throwIfError(backlogResult.error, 'No se pudieron cargar las actividades pendientes')
  throwIfError(watchedResult.error, 'No se pudo cargar el historial de películas')

  const rawMembers = (membersResult.data ?? []) as CalendarMember[]
  const memberIds = new Set(rawMembers.map((member) => member.id))

  // Evita mostrar bloques cuyo propietario ya no puede participar en la comunidad.
  const availability = ((availabilityResult.data ?? []) as AvailabilitySlot[])
    .filter((slot) => memberIds.has(slot.user_id))

  const rawScheduled = (scheduledResult.data ?? []) as Array<
    Omit<ScheduledEvent, 'cover_url'>
  >
  const rawBacklog = (backlogResult.data ?? []) as Array<
    Omit<BacklogEvent, 'cover_url' | 'open_options_count' | 'unique_voters_count'>
  >

  const rawWatched = (watchedResult.data ?? []) as Array<Omit<ScheduledEvent, 'cover_url'>>
  const coverPaths = [
    ...rawWatched.map((event) => event.cover_path),
    ...rawScheduled.map((event) => event.cover_path),
    ...rawBacklog.map((event) => event.cover_path),
  ]

  // Resumen ligero de opciones abiertas y votantes únicos para las tarjetas de la bandeja.
  const backlogIds = rawBacklog.map((event) => event.id)
  const openOptionsPromise =
    backlogIds.length > 0
      ? supabase
          .from('event_date_options')
          .select('id, event_id, date_option_votes(user_id)')
          .in('event_id', backlogIds)
          .eq('status', 'open')
      : Promise.resolve({ data: [], error: null })

  const [coverMap, openOptionsResult, members] = await Promise.all([
    resolveCoverUrls(coverPaths),
    openOptionsPromise,
    resolveMemberAvatars(rawMembers),
  ])

  const openOptionsCountByEvent = new Map<string, number>()
  const votersByEvent = new Map<string, Set<string>>()

  if (!openOptionsResult.error && Array.isArray(openOptionsResult.data)) {
    for (const row of openOptionsResult.data as Array<{
      id: string
      event_id: string
      date_option_votes?: Array<{ user_id: string }> | null
    }>) {
      openOptionsCountByEvent.set(
        row.event_id,
        (openOptionsCountByEvent.get(row.event_id) ?? 0) + 1,
      )
      if (!votersByEvent.has(row.event_id)) {
        votersByEvent.set(row.event_id, new Set())
      }
      const voterSet = votersByEvent.get(row.event_id)!
      for (const vote of row.date_option_votes ?? []) {
        if (memberIds.has(vote.user_id)) {
          voterSet.add(vote.user_id)
        }
      }
    }
  }

  const withCover = (event: Omit<ScheduledEvent, 'cover_url'>): ScheduledEvent => ({
    ...event,
    cover_url: eventCoverUrl(event, coverMap),
  })
  const watchedMovies = rawWatched.map(withCover)
  const start = Date.parse(rangeStart)
  const end = Date.parse(rangeEnd)
  const scheduledEvents = [
    ...rawScheduled.map(withCover),
    ...watchedMovies.filter((event) => Date.parse(event.starts_at) < end && Date.parse(event.ends_at) > start),
  ]

  const backlogEvents: BacklogEvent[] = rawBacklog.map((event) => ({
    ...event,
    cover_url: eventCoverUrl(event, coverMap),
    open_options_count: openOptionsCountByEvent.get(event.id) ?? 0,
    unique_voters_count: votersByEvent.get(event.id)?.size ?? 0,
  }))

  return {
    members,
    availability,
    scheduledEvents,
    backlogEvents,
    watchedMovies,
  }
}

// Inserta un intervalo de disponibilidad para el usuario autenticado. RLS valida user_id.
export async function createAvailabilitySlot(input: {
  userId: string
  startsAt: string
  endsAt: string
  note: string | null
}): Promise<AvailabilitySlot> {
  const { data, error } = await supabase
    .from('availability_slots')
    .insert({
      user_id: input.userId,
      starts_at: input.startsAt,
      ends_at: input.endsAt,
      note: input.note,
    })
    .select('id, user_id, starts_at, ends_at, note, created_at, updated_at')
    .single()

  throwIfError(error, 'No se pudo guardar la disponibilidad')
  return data as AvailabilitySlot
}

// Elimina únicamente el bloque indicado que pertenezca al propio usuario (además de RLS).
export async function deleteAvailabilitySlot(slotId: string, userId: string) {
  const { error } = await supabase
    .from('availability_slots')
    .delete()
    .eq('id', slotId)
    .eq('user_id', userId)

  throwIfError(error, 'No se pudo eliminar el bloque de disponibilidad')
}
