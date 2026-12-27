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
  CompletedActivity,
  OpenVotingDate,
  ScheduledEvent,
} from '../types/calendar'

function throwIfError(error: { message: string } | null, operation: string) {
  if (error) {
    throw new Error(`${operation}: ${error.message}`)
  }
}

const SCHEDULED_FIELDS =
  'id, title, status, description, category, genres, season_number, episode_number, episode_total, cover_path, catalog_metadata, catalog_image_url, external_url, location, starts_at, ends_at, created_by, scheduled_by, coordination_status, discord_message_id, monthly_pick:calendar_monthly_members!picked_event_id(month_start), monthly_feature:monthly_movie_assignments(member_id)'

type MonthlyFeature = { member_id: string } | { member_id: string }[] | null
const featuredMemberId = (feature: MonthlyFeature) => (Array.isArray(feature) ? feature[0] : feature)?.member_id ?? null

type ScheduledEventRow = Omit<ScheduledEvent, 'cover_url' | 'monthly_member_pick'> & {
  monthly_pick: { month_start: string } | { month_start: string }[] | null
  monthly_feature: MonthlyFeature
}

// Carga miembros activos, disponibilidad, eventos programados y bandeja de pendientes
// dentro del rango visible del calendario.
export async function loadCalendarData(
  rangeStart: string,
  rangeEnd: string,
): Promise<CalendarData> {
  const now = new Date().toISOString()
  const [membersResult, availabilityResult, scheduledResult, backlogResult, completedResult] =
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
          'id, title, description, category, genres, season_number, episode_number, episode_total, cover_path, catalog_metadata, catalog_image_url, external_url, location, coordination_status, voting_closes_at, created_by, created_at, monthly_feature:monthly_movie_assignments(member_id)',
        )
        .eq('status', 'approved')
        .eq('schedule_state', 'unscheduled')
        .order('created_at', { ascending: false }),
      supabase
        .from('events').select(SCHEDULED_FIELDS + ', event_ratings(user_id, rating, comment)')
        .in('status', ['approved', 'completed']).eq('schedule_state', 'scheduled')
        .lte('ends_at', now).order('ends_at', { ascending: false }),
    ])

  throwIfError(membersResult.error, 'No se pudieron cargar los miembros')
  throwIfError(availabilityResult.error, 'No se pudo cargar la disponibilidad')
  throwIfError(scheduledResult.error, 'No se pudieron cargar los eventos')
  throwIfError(backlogResult.error, 'No se pudieron cargar las actividades pendientes')
  throwIfError(completedResult.error, 'No se pudo cargar el historial de actividades')

  const rawMembers = (membersResult.data ?? []) as CalendarMember[]
  const memberIds = new Set(rawMembers.map((member) => member.id))

  // Evita mostrar bloques cuyo propietario ya no puede participar en la comunidad.
  const availability = ((availabilityResult.data ?? []) as AvailabilitySlot[])
    .filter((slot) => memberIds.has(slot.user_id))

  const rawScheduled = (scheduledResult.data ?? []) as ScheduledEventRow[]
  const rawBacklog = (backlogResult.data ?? []) as Array<
    Omit<BacklogEvent, 'cover_url' | 'open_options_count' | 'unique_voters_count'> & { monthly_feature: MonthlyFeature }
  >

  const rawCompleted = (completedResult.data ?? []) as unknown as Array<
    ScheduledEventRow & { event_ratings: CompletedActivity['ratings'] }
  >
  const coverPaths = [
    ...rawCompleted.map((event) => event.cover_path),
    ...rawScheduled.map((event) => event.cover_path),
    ...rawBacklog.map((event) => event.cover_path),
  ]

  // Carga las respuestas por fecha para el calendario y cuenta votantes únicos para la bandeja.
  const backlogIds = rawBacklog.map((event) => event.id)
  const openOptionsPromise =
    backlogIds.length > 0
      ? supabase
          .from('event_date_options')
          .select('id, event_id, starts_at, ends_at, date_option_votes(user_id, response)')
          .in('event_id', backlogIds)
          .eq('status', 'open')
      : Promise.resolve({ data: [], error: null })

  const [coverMap, openOptionsResult, members] = await Promise.all([
    resolveCoverUrls(coverPaths),
    openOptionsPromise,
    resolveMemberAvatars(rawMembers),
  ])
  throwIfError(openOptionsResult.error, 'No se pudieron cargar las fechas en votación')

  const votingDates: OpenVotingDate[] = []
  const openOptionsCountByEvent = new Map<string, number>()
  const votersByEvent = new Map<string, Set<string>>()

  if (Array.isArray(openOptionsResult.data)) {
    const viewStart = Date.parse(rangeStart)
    const viewEnd = Date.parse(rangeEnd)
    const currentTime = Date.parse(now)
    for (const { date_option_votes, ...date } of openOptionsResult.data as Array<
      Omit<OpenVotingDate, 'votes'> & { date_option_votes: OpenVotingDate['votes'] | null }
    >) {
      const startsAt = Date.parse(date.starts_at)
      if (startsAt > currentTime && startsAt < viewEnd && Date.parse(date.ends_at) > viewStart) {
        votingDates.push({ ...date, votes: date_option_votes ?? [] })
      }
      openOptionsCountByEvent.set(
        date.event_id,
        (openOptionsCountByEvent.get(date.event_id) ?? 0) + 1,
      )
      if (!votersByEvent.has(date.event_id)) {
        votersByEvent.set(date.event_id, new Set())
      }
      const voterSet = votersByEvent.get(date.event_id)!
      for (const vote of date_option_votes ?? []) {
        if (memberIds.has(vote.user_id)) {
          voterSet.add(vote.user_id)
        }
      }
    }
  }

  const withCover = ({ monthly_pick, monthly_feature, ...event }: ScheduledEventRow): ScheduledEvent => ({
    ...event,
    cover_url: eventCoverUrl(event, coverMap),
    monthly_member_pick: Boolean(featuredMemberId(monthly_feature)) || (Array.isArray(monthly_pick) ? monthly_pick.length > 0 : Boolean(monthly_pick)),
    monthly_feature_member_id: featuredMemberId(monthly_feature),
  })
  const completedActivities: CompletedActivity[] = rawCompleted.map(({ event_ratings, ...event }) => ({
    ...withCover(event), ratings: event_ratings ?? [],
  }))
  const start = Date.parse(rangeStart)
  const end = Date.parse(rangeEnd)
  const eventsById = new Map(rawScheduled.map((event) => [event.id, withCover(event)]))
  for (const event of completedActivities) {
    if (Date.parse(event.starts_at) < end && Date.parse(event.ends_at) > start) eventsById.set(event.id, event)
  }
  const scheduledEvents = [...eventsById.values()]

  const backlogEvents: BacklogEvent[] = rawBacklog.map(({ monthly_feature, ...event }) => ({
    ...event,
    cover_url: eventCoverUrl(event, coverMap),
    open_options_count: openOptionsCountByEvent.get(event.id) ?? 0,
    unique_voters_count: votersByEvent.get(event.id)?.size ?? 0,
    monthly_feature_member_id: featuredMemberId(monthly_feature),
  }))

  return {
    members,
    availability,
    scheduledEvents,
    backlogEvents,
    completedActivities,
    votingDates,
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
