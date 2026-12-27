/*
 * Tipos compartidos por los servicios y componentes del calendario, propuestas,
 * coordinación de fechas, votaciones y confirmación de asistencia.
 * Si cambia el esquema SQL de Supabase, revisar estas interfaces, calendarService.ts,
 * proposalService.ts y coordinationService.ts.
 */

import type { CatalogMetadata } from '../../supabase/functions/_shared/catalog-types'

// Miembro aprobado que puede aparecer en el calendario compartido.
export interface CalendarMember {
  id: string
  display_name: string
  avatar_url: string | null
  avatar_path?: string | null
  color: string | null
  role: 'admin' | 'member'
}

// Intervalo de disponibilidad personal almacenado en availability_slots (timestamps ISO).
export interface AvailabilitySlot {
  id: string
  user_id: string
  starts_at: string
  ends_at: string
  note: string | null
  created_at: string
  updated_at: string
}

export type EventCategory = 'movie' | 'series' | 'anime' | 'game' | 'outing' | 'meal' | 'other'

export type EventStatus =
  | 'pending_approval'
  | 'approved'
  | 'rejected'
  | 'cancelled'
  | 'completed'

export type CoordinationStatus =
  | 'not_started'
  | 'voting'
  | 'no_quorum'
  | 'finalized'

export type DateOptionStatus = 'open' | 'selected' | 'closed'

export type DateVoteResponse = 'available' | 'unavailable' | 'maybe'

export type EventAttendanceResponse = 'yes' | 'no' | 'maybe'

export interface DateOptionVote {
  id: string
  option_id: string
  user_id: string
  response: DateVoteResponse
  created_at: string
  updated_at: string
}

export interface EventDateOption {
  id: string
  event_id: string
  starts_at: string
  ends_at: string
  proposed_by: string | null
  status: DateOptionStatus
  created_at: string
  votes: DateOptionVote[]
}

export interface EventResponseItem {
  id: string
  event_id: string
  user_id: string
  response: EventAttendanceResponse
  created_at: string
  updated_at: string
}

// Evento que ya tiene fecha y hora definitivas.
export interface EventCatalogFields {
  genres: string[] | null
  catalog_metadata: CatalogMetadata | null
  catalog_image_url: string | null
}

export interface EventEpisodeFields {
  season_number: number | null
  episode_number: number | null
  episode_total: number | null
}

export interface ScheduledEvent extends EventCatalogFields, EventEpisodeFields {
  id: string
  status: 'approved' | 'completed'
  title: string
  description: string | null
  category: EventCategory
  cover_path: string | null
  cover_url: string | null
  external_url: string | null
  location: string | null
  starts_at: string
  ends_at: string
  created_by: string | null
  scheduled_by: string | null
  coordination_status: CoordinationStatus
  discord_message_id: string | null
  monthly_member_pick: boolean
  monthly_feature_member_id?: string | null
}

export interface ActivityRating {
  user_id: string
  rating: number
  comment: string | null
}

export interface CompletedActivity extends ScheduledEvent {
  ratings: ActivityRating[]
}

export type OpenVotingDate = Pick<EventDateOption, 'id' | 'event_id' | 'starts_at' | 'ends_at'> & {
  votes: Array<Pick<DateOptionVote, 'user_id' | 'response'>>
}

// Evento aprobado que todavía no tiene fecha definitiva; aparece en la bandeja inferior.
export interface BacklogEvent extends EventCatalogFields, EventEpisodeFields {
  id: string
  title: string
  description: string | null
  category: EventCategory
  cover_path: string | null
  cover_url: string | null
  external_url: string | null
  location: string | null
  coordination_status: CoordinationStatus
  voting_closes_at: string | null
  created_by: string | null
  created_at: string
  open_options_count: number
  unique_voters_count: number
  monthly_feature_member_id?: string | null
}

export interface ProposalAuthor {
  id: string
  display_name: string
  avatar_url: string | null
  avatar_path?: string | null
  color: string | null
}

// Resultado agregado de la carga del calendario.
export interface CalendarData {
  members: CalendarMember[]
  availability: AvailabilitySlot[]
  scheduledEvents: ScheduledEvent[]
  backlogEvents: BacklogEvent[]
  completedActivities: CompletedActivity[]
  votingDates: OpenVotingDate[]
}
