/*
 * Servicio de propuestas de actividades: creación con subida segura de portada,
 * resolución de URLs firmadas para Storage privado y programación compartida.
 * Todas las operaciones usan la sesión JWT del usuario y dependen de RLS/triggers.
 */

import {
  hasEpisodes,
  MAX_EPISODE_NUMBER,
  PROPOSAL_DESCRIPTION_MAX_LENGTH,
  PROPOSAL_DESCRIPTION_MIN_LENGTH,
  PROPOSAL_TITLE_MAX_LENGTH,
  validateExternalUrl,
} from '../lib/eventHelpers'
import type { ProcessedCoverImage } from '../lib/imageProcessing'
import { supabase } from '../lib/supabase'
import { isCatalogImage, type CatalogItem, type CatalogMetadata } from '../../supabase/functions/_shared/catalog-types'
import type { BacklogEvent, EventCategory, EventEpisodeFields } from '../types/calendar'

export const EVENT_COVERS_BUCKET = 'event-covers'
const SIGNED_URL_TTL_SECONDS = 3600

export interface CreateProposalInput extends EventEpisodeFields {
  title: string
  description: string
  category: EventCategory
  genres: string[]
  externalUrl: string
  coverImage: ProcessedCoverImage | null
  catalogItem: CatalogItem | null
  useCatalogImage: boolean
}

export interface CreatedProposalResult {
  id: string
  title: string
  coverPath: string | null
}

// Genera URLs firmadas temporales para rutas privadas en el bucket event-covers.
// Si el bucket aún no existe o algún archivo falta, devuelve las rutas disponibles
// sin romper el resto de la pantalla.
export async function resolveCoverUrls(
  paths: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const uniquePaths = [
    ...new Set(
      paths.filter((path): path is string => typeof path === 'string' && path.trim().length > 0),
    ),
  ]

  const urlMap = new Map<string, string>()
  if (uniquePaths.length === 0) return urlMap

  const { data, error } = await supabase.storage
    .from(EVENT_COVERS_BUCKET)
    .createSignedUrls(uniquePaths, SIGNED_URL_TTL_SECONDS)

  if (error || !data) {
    return urlMap
  }

  for (const item of data) {
    if (item.path && item.signedUrl && !item.error) {
      urlMap.set(item.path, item.signedUrl)
    }
  }

  return urlMap
}

export function eventCoverUrl(event: {
  cover_path: string | null
  catalog_metadata: CatalogMetadata | null
  catalog_image_url: string | null
}, signed: Map<string, string>): string | null {
  const uploaded = event.cover_path ? signed.get(event.cover_path) : null
  const { catalog_metadata, catalog_image_url } = event
  return uploaded ?? (isCatalogImage(catalog_metadata?.provider, catalog_image_url) ? catalog_image_url : null)
}

function buildCoverObjectPath(
  userId: string,
  eventId: string,
  extension: ProcessedCoverImage['extension'],
): string {
  const randomSuffix =
    typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

  return `${userId}/${eventId}/cover-${randomSuffix}.${extension}`
}

function normalizeProposalTitle(title: string): string {
  return title.normalize('NFD').replace(/\p{Mark}/gu, '').toLocaleLowerCase('es')
    .replace(/[^\p{Letter}\p{Number}]+/gu, ' ').trim()
}

export async function findDuplicateProposal(
  input: Pick<CreateProposalInput, 'title' | 'category' | 'catalogItem' | 'season_number' | 'episode_number'>,
  excludeEventId?: string,
) {
  const title = normalizeProposalTitle(input.title)
  const item = input.catalogItem
  const pageSize = 250

  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('events')
      .select('id, title, status, schedule_state, ends_at, season_number, episode_number, catalog_metadata')
      .eq('category', input.category)
      .in('status', ['approved', 'completed'])
      .order('id')
      .range(offset, offset + pageSize - 1)

    if (error) throw new Error('No se pudo comprobar si la actividad ya existe. Intenta nuevamente.')

    const match = data.find((event) => {
      if (excludeEventId && event.id === excludeEventId) return false
      const sameEpisode = (event.episode_number ?? null) === input.episode_number
      const sameSeason = event.season_number == null || input.season_number === null || event.season_number === input.season_number
      const sameCatalogItem = item && event.catalog_metadata?.provider === item.provider
        && event.catalog_metadata.externalId === item.externalId
      return sameEpisode && sameSeason && (sameCatalogItem || (title && normalizeProposalTitle(event.title) === title))
    })

    if (match) {
      const completed = match.status === 'completed' || (match.ends_at && Date.parse(match.ends_at) <= Date.now())
      const location = completed ? 'en Actividades realizadas'
        : match.schedule_state === 'scheduled' ? 'en el calendario' : 'en Pendientes por programar'
      return { title: match.title as string, location }
    }
    if (data.length < pageSize) return null
  }
}

function proposalCatalog(item: CatalogItem) {
  return {
    provider: item.provider, externalId: item.externalId, originalTitle: item.originalTitle,
    releaseDate: item.releaseDate, genres: item.genres, runtime: item.runtime,
    developer: item.developer, publisher: item.publisher, platforms: item.platforms,
    imdbId: item.imdbId, backdropUrl: item.backdropUrl,
  }
}

export async function editProposal(
  event: BacklogEvent, input: CreateProposalInput, keepExistingCover: boolean, monthlyMemberId: string | null,
): Promise<CreatedProposalResult> {
  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData.user) throw new Error('Inicia sesión nuevamente.')
  const bucket = supabase.storage.from(EVENT_COVERS_BUCKET)
  const newPath = input.coverImage ? buildCoverObjectPath(authData.user.id, event.id, input.coverImage.extension) : null
  if (newPath && input.coverImage) {
    const { error } = await bucket.upload(newPath, input.coverImage.blob, { contentType: input.coverImage.mimeType, cacheControl: '3600' })
    if (error) throw new Error('No se pudo subir la portada.')
  }
  const coverPath = newPath ?? (keepExistingCover ? event.cover_path : null)
  const item = input.catalogItem
  const catalog = item ? proposalCatalog(item) : input.category === event.category ? event.catalog_metadata : null
  const catalogImage = item?.imageUrl ?? (item ? null : event.catalog_image_url)
  const { error } = await supabase.rpc('agenda_edit_pending_proposal', {
    p_event_id: event.id,
    p_monthly_member_id: monthlyMemberId,
    p_changes: {
      title: input.title, description: input.description, category: input.category, genres: input.genres,
      season_number: input.season_number, episode_number: input.episode_number, episode_total: input.episode_total,
      external_url: input.externalUrl, cover_path: coverPath, catalog_metadata: catalog,
      catalog_image_url: input.useCatalogImage && isCatalogImage(catalog?.provider, catalogImage) ? catalogImage : null,
    },
  })
  if (error) {
    if (newPath) {
      const current = await supabase.from('events').select('cover_path').eq('id', event.id).maybeSingle()
      if (!current.error && current.data?.cover_path !== newPath) await bucket.remove([newPath])
    }
    throw new Error(error.message)
  }
  return { id: event.id, title: input.title, coverPath }
}

// Prepara la fila y la portada en privado antes de publicar en la bandeja.
export async function createProposal(
  input: CreateProposalInput,
): Promise<CreatedProposalResult> {
  const title = input.title.trim()
  const description = input.description.trim()

  if (title.length < 1 || title.length > PROPOSAL_TITLE_MAX_LENGTH) {
    throw new Error(`El título debe tener entre 1 y ${PROPOSAL_TITLE_MAX_LENGTH} caracteres.`)
  }

  if (
    description.length < PROPOSAL_DESCRIPTION_MIN_LENGTH ||
    description.length > PROPOSAL_DESCRIPTION_MAX_LENGTH
  ) {
    throw new Error(
      `La descripción debe tener entre ${PROPOSAL_DESCRIPTION_MIN_LENGTH} y ${PROPOSAL_DESCRIPTION_MAX_LENGTH} caracteres.`,
    )
  }

  const episodic = hasEpisodes(input.category)
  const seasonNumber = episodic ? input.season_number : null
  const episodeNumber = episodic ? input.episode_number : null
  const episodeTotal = episodic ? input.episode_total : null
  if (seasonNumber !== null &&
      (!Number.isInteger(seasonNumber) || seasonNumber < 1 || seasonNumber > MAX_EPISODE_NUMBER)) {
    throw new Error('Ingresa un número de temporada entero y mayor que cero.')
  }
  if (episodeNumber !== null &&
      (!Number.isInteger(episodeNumber) || episodeNumber < 1 || episodeNumber > MAX_EPISODE_NUMBER)) {
    throw new Error('Ingresa un número de capítulo entero y mayor que cero.')
  }
  if (episodeTotal !== null &&
      (episodeNumber === null || !Number.isInteger(episodeTotal) || episodeTotal < episodeNumber || episodeTotal > MAX_EPISODE_NUMBER)) {
    throw new Error('Ingresa un capítulo y un total igual o mayor a ese capítulo.')
  }

  const urlCheck = validateExternalUrl(input.externalUrl)
  if (!urlCheck.valid) {
    throw new Error(urlCheck.error ?? 'El enlace externo no es válido.')
  }

  const { data: authData, error: authError } = await supabase.auth.getUser()
  if (authError || !authData.user) {
    throw new Error('Tu sesión no es válida o expiró. Inicia sesión nuevamente.')
  }

  const userId = authData.user.id
  const item = input.catalogItem
  const catalog = item ? proposalCatalog(item) : null

  const { data: insertedEvent, error: insertError } = await supabase
    .from('events')
    .insert({
      title,
      description,
      category: input.category,
      genres: input.genres,
      season_number: seasonNumber,
      episode_number: episodeNumber,
      episode_total: episodeTotal,
      external_url: urlCheck.normalized,
      cover_path: null,
      ...(catalog && {
        catalog_metadata: catalog,
        catalog_image_url: input.useCatalogImage && isCatalogImage(catalog.provider, item?.imageUrl) ? item.imageUrl : null,
      }),
      created_by: userId,
      status: 'pending_approval',
      schedule_state: 'unscheduled',
      coordination_status: 'not_started',
      starts_at: null,
      ends_at: null,
    })
    .select('id, title')
    .single()

  if (insertError || !insertedEvent) {
    throw new Error(
      `No se pudo crear la propuesta: ${insertError?.message ?? 'permiso denegado o error de servidor'}`,
    )
  }

  const coverPath = input.coverImage
    ? buildCoverObjectPath(userId, insertedEvent.id, input.coverImage.extension)
    : null

  if (coverPath && input.coverImage) {
    const { error } = await supabase.storage
      .from(EVENT_COVERS_BUCKET)
      .upload(coverPath, input.coverImage.blob, {
        contentType: input.coverImage.mimeType,
        upsert: false,
        cacheControl: '3600',
      })
    if (error) {
      await discardDraft(insertedEvent.id, coverPath)
      throw new Error('No se pudo subir la portada: ' + error.message)
    }
  }

  const { error } = await supabase.rpc('agenda_publish_proposal', {
    p_event_id: insertedEvent.id,
    p_cover_path: coverPath,
  })
  if (error) {
    await discardDraft(insertedEvent.id, coverPath)
    throw new Error('No se pudo publicar la sugerencia: ' + error.message)
  }

  return { id: insertedEvent.id, title: insertedEvent.title, coverPath }
}

async function discardDraft(eventId: string, coverPath: string | null) {
  const { data: deleted } = await supabase.from('events')
    .delete().eq('id', eventId).eq('status', 'pending_approval').select('id').maybeSingle()
  // Si el servidor publicó la fila pese a un error de transporte, conserva su imagen.
  if (deleted && coverPath) await supabase.storage.from(EVENT_COVERS_BUCKET).remove([coverPath])
}

export async function scheduleProposal(eventId: string, startsAt: string, endsAt: string, location: string) {
  const { data, error } = await supabase.rpc('agenda_schedule_proposal', {
    p_event_id: eventId, p_starts_at: startsAt, p_ends_at: endsAt, p_location: location,
  })
  if (error) throw new Error(error.message)
  return data === 'completed' ? 'completed' : 'approved'
}

export async function removeProposal(eventId: string) {
  const { error } = await supabase.rpc('agenda_remove_proposal', { p_event_id: eventId })
  if (error) throw new Error(error.message)
}
