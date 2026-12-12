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

export type EventCategory = 'movie' | 'game' | 'outing' | 'meal' | 'other'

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
  catalog_metadata: CatalogMetadata | null
  catalog_image_url: string | null
}

export interface ScheduledEvent extends EventCatalogFields {
  id: string
  status: 'approved' | 'completed'
  title: string
  description: string | null
  category: EventCategory
  cover_path: string | null
  cover_url: string | null
  external_url: string | null
  location: string | null
  quorum: number
  starts_at: string
  ends_at: string
  created_by: string | null
  coordination_status: CoordinationStatus
  discord_message_id: string | null
}

// Evento aprobado que todavía no tiene fecha definitiva; aparece en la bandeja inferior.
export interface BacklogEvent extends EventCatalogFields {
  id: string
  title: string
  description: string | null
  category: EventCategory
  cover_path: string | null
  cover_url: string | null
  external_url: string | null
  location: string | null
  quorum: number
  coordination_status: CoordinationStatus
  voting_closes_at: string | null
  created_by: string | null
  created_at: string
  open_options_count: number
  unique_voters_count: number
}

export interface ProposalAuthor {
  id: string
  display_name: string
  avatar_url: string | null
  avatar_path?: string | null
  color: string | null
}

// Propuesta pendiente de revisión en el panel administrativo.
export interface PendingProposal extends EventCatalogFields {
  id: string
  title: string
  description: string | null
  category: EventCategory
  cover_path: string | null
  cover_url: string | null
  external_url: string | null
  quorum: number
  status: 'pending_approval'
  created_by: string | null
  created_at: string
  author: ProposalAuthor | null
}

// Resultado agregado de la carga del calendario.
export interface CalendarData {
  members: CalendarMember[]
  availability: AvailabilitySlot[]
  scheduledEvents: ScheduledEvent[]
  backlogEvents: BacklogEvent[]
  watchedMovies: ScheduledEvent[]
}
