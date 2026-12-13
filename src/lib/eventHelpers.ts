/*
 * Utilidades compartidas para categorías, estados de coordinación y validación
 * segura de enlaces externos de propuestas y eventos.
 */

import { Temporal } from 'temporal-polyfill'
import type { BacklogEvent, DateVoteResponse, EventAttendanceResponse, EventCategory, EventEpisodeFields } from '../types/calendar'

export const PROPOSAL_TITLE_MAX_LENGTH = 150
export const PROPOSAL_DESCRIPTION_MIN_LENGTH = 5
export const PROPOSAL_DESCRIPTION_MAX_LENGTH = 1000
export const PROPOSAL_URL_MAX_LENGTH = 500
export const EVENT_LOCATION_MAX_LENGTH = 200
export const MAX_EPISODE_NUMBER = 2_147_483_647
export const DATE_VOTE_LABEL: Record<DateVoteResponse, string> = {
  available: 'Disponible',
  unavailable: 'No disponible',
  maybe: 'Quizás',
}

export const ATTENDANCE_LABEL: Record<EventAttendanceResponse, string> = {
  yes: 'Sí',
  no: 'No',
  maybe: 'Quizás',
}

export const CALENDAR_TIME_ZONE = 'America/Santiago'

export const EVENT_CATEGORY_OPTIONS: ReadonlyArray<{
  value: EventCategory
  label: string
}> = [
  { value: 'movie', label: 'Película' },
  { value: 'series', label: 'Serie' },
  { value: 'anime', label: 'Anime' },
  { value: 'game', label: 'Videojuego' },
  { value: 'meal', label: 'Comida' },
  { value: 'outing', label: 'Salida' },
  { value: 'other', label: 'Otra' },
]

export function categoryLabel(category: EventCategory): string {
  const labels: Record<EventCategory, string> = {
    movie: 'Película',
    series: 'Serie',
    anime: 'Anime',
    game: 'Videojuego',
    outing: 'Salida',
    meal: 'Comida',
    other: 'Actividad',
  }
  return labels[category]
}

export function hasEpisodes(category: EventCategory): category is 'series' | 'anime' {
  return category === 'series' || category === 'anime'
}

export function episodeLabel({ season_number, episode_number, episode_total }: EventEpisodeFields): string | null {
  const parts: string[] = []
  if (season_number != null) parts.push(`Temporada ${season_number}`)
  if (episode_number != null) {
    parts.push(episode_total == null ? `Capítulo ${episode_number}` : `Capítulo ${episode_number} de ${episode_total}`)
  }
  return parts.join(' · ') || null
}

export function coordinationLabel(
  status: BacklogEvent['coordination_status'],
): string {
  const labels: Record<BacklogEvent['coordination_status'], string> = {
    not_started: 'Sin coordinación',
    voting: 'En votación',
    no_quorum: 'Por coordinar',
    finalized: 'Coordinación cerrada',
  }
  return labels[status]
}

export function validateExternalUrl(rawUrl: string): {
  valid: boolean
  normalized: string | null
  error?: string
} {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return { valid: true, normalized: null }
  }

  if (trimmed.length > PROPOSAL_URL_MAX_LENGTH) {
    return {
      valid: false,
      normalized: null,
      error: `El enlace no puede superar los ${PROPOSAL_URL_MAX_LENGTH} caracteres.`,
    }
  }

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalized: null,
        error: 'El enlace debe comenzar con http:// o https://.',
      }
    }
    if (!parsed.hostname) {
      return {
        valid: false,
        normalized: null,
        error: 'Ingresa una URL válida.',
      }
    }
    return { valid: true, normalized: parsed.toString() }
  } catch {
    return {
      valid: false,
      normalized: null,
      error: 'Ingresa un enlace válido (ejemplo: https://ejemplo.com).',
    }
  }
}

export function getSafeExternalHref(url: string | null | undefined): string | null {
  if (!url) return null
  const result = validateExternalUrl(url)
  return result.valid ? result.normalized : null
}

const SANTIAGO_PARTS_FORMAT = new Intl.DateTimeFormat('en-CA', {
  timeZone: CALENDAR_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

const OPTION_DAY_FORMAT = new Intl.DateTimeFormat('es-CL', {
  timeZone: CALENDAR_TIME_ZONE,
  weekday: 'short',
  day: 'numeric',
  month: 'short',
})

const OPTION_TIME_FORMAT = new Intl.DateTimeFormat('es-CL', {
  timeZone: CALENDAR_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const FULL_DATETIME_FORMAT = new Intl.DateTimeFormat('es-CL', {
  timeZone: CALENDAR_TIME_ZONE,
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

// Rechaza horas inexistentes o ambiguas durante un cambio de hora en Santiago.
export function santiagoDateTimeToIso(dateStr: string, timeStr: string): string {
  try {
    return Temporal.PlainDateTime.from(dateStr + 'T' + timeStr)
      .toZonedDateTime(CALENDAR_TIME_ZONE, { disambiguation: 'reject' })
      .toInstant().toString()
  } catch {
    throw new Error('La fecha u hora no es válida o es ambigua en el horario de Santiago.')
  }
}

export function santiagoDay(date: Date): Temporal.PlainDate {
  return Temporal.Instant.fromEpochMilliseconds(date.getTime())
    .toZonedDateTimeISO(CALENDAR_TIME_ZONE).toPlainDate()
}

export function santiagoDayStart(day: Temporal.PlainDate): string {
  return day.toZonedDateTime(CALENDAR_TIME_ZONE).toInstant().toString()
}

export function isoToSantiagoDateAndTime(iso: string): {
  date: string
  time: string
} {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return { date: '', time: '' }
  }
  const parts = SANTIAGO_PARTS_FORMAT.formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''

  const hour = get('hour') === '24' ? '00' : get('hour')
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${hour}:${get('minute')}`,
  }
}

export function formatSantiagoOptionRange(startsIso: string, endsIso: string): string {
  const start = new Date(startsIso)
  const end = new Date(endsIso)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return ''
  }

  const startDay = OPTION_DAY_FORMAT.format(start)
  const endDay = OPTION_DAY_FORMAT.format(end)
  const startTime = OPTION_TIME_FORMAT.format(start)
  const endTime = OPTION_TIME_FORMAT.format(end)

  if (startDay === endDay) {
    return `${startDay} · ${startTime} – ${endTime}`
  }
  return `${startDay} ${startTime} – ${endDay} ${endTime}`
}

export function formatSantiagoDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return FULL_DATETIME_FORMAT.format(date)
}
