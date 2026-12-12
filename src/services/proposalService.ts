/*
 * Servicio de propuestas de actividades: creación con subida segura de portada,
 * resolución de URLs firmadas para Storage privado y moderación administrativa.
 * Todas las operaciones usan la sesión JWT del usuario y dependen de RLS/triggers.
 */

import {
  PROPOSAL_DESCRIPTION_MAX_LENGTH,
  PROPOSAL_DESCRIPTION_MIN_LENGTH,
  PROPOSAL_TITLE_MAX_LENGTH,
  REJECTION_REASON_MAX_LENGTH,
  validateExternalUrl,
} from '../lib/eventHelpers'
import type { ProcessedCoverImage } from '../lib/imageProcessing'
import { supabase } from '../lib/supabase'
import { resolveMemberAvatars } from './memberService'
import { isCatalogImage, type CatalogItem, type CatalogMetadata } from '../../supabase/functions/_shared/catalog-types'
import type {
  EventCategory,
  PendingProposal,
  ProposalAuthor,
} from '../types/calendar'

export const EVENT_COVERS_BUCKET = 'event-covers'
const SIGNED_URL_TTL_SECONDS = 3600

export interface CreateProposalInput {
  title: string
  description: string
  category: EventCategory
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

// Crea una propuesta pendiente sin fecha. Si incluye portada:
// 1) crea el registro en events (status='pending_approval'),
// 2) sube la imagen comprimida a Storage,
// 3) guarda cover_path en events.
// Aplica limpieza compensatoria en caso de fallo para evitar archivos o filas huérfanas.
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
  const catalog = item ? {
    provider: item.provider, externalId: item.externalId, originalTitle: item.originalTitle,
    releaseDate: item.releaseDate, genres: item.genres, runtime: item.runtime,
    developer: item.developer, publisher: item.publisher, platforms: item.platforms,
    imdbId: item.imdbId, backdropUrl: item.backdropUrl,
  } : null

  const { data: insertedEvent, error: insertError } = await supabase
    .from('events')
    .insert({
      title,
      description,
      category: input.category,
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

  if (!input.coverImage) {
    return {
      id: insertedEvent.id,
      title: insertedEvent.title,
      coverPath: null,
    }
  }

  const coverPath = buildCoverObjectPath(
    userId,
    insertedEvent.id,
    input.coverImage.extension,
  )

  const { error: uploadError } = await supabase.storage
    .from(EVENT_COVERS_BUCKET)
    .upload(coverPath, input.coverImage.blob, {
      contentType: input.coverImage.mimeType,
      upsert: false,
      cacheControl: '3600',
    })

  if (uploadError) {
    await supabase.from('events').delete().eq('id', insertedEvent.id).eq('status', 'pending_approval')
    throw new Error(`No se pudo subir la portada: ${uploadError.message}`)
  }

  const { data: updatedEvent, error: updateError } = await supabase
    .from('events')
    .update({ cover_path: coverPath })
    .eq('id', insertedEvent.id)
    .eq('created_by', userId)
    .eq('status', 'pending_approval')
    .select('id').maybeSingle()

  if (updateError || !updatedEvent) {
    await supabase.storage.from(EVENT_COVERS_BUCKET).remove([coverPath])
    await supabase.from('events').delete().eq('id', insertedEvent.id).eq('status', 'pending_approval')
    throw new Error(
      `No se pudo guardar la ruta de la portada: ${updateError?.message ?? 'otro usuario modificó la propuesta'}`,
    )
  }

  return {
    id: insertedEvent.id,
    title: insertedEvent.title,
    coverPath,
  }
}

interface RawPendingProposalRow {
  catalog_metadata: CatalogMetadata | null
  catalog_image_url: string | null
  id: string
  title: string
  description: string | null
  category: EventCategory
  cover_path: string | null
  external_url: string | null
  quorum: number
  status: 'pending_approval'
  created_by: string | null
  created_at: string
  author: ProposalAuthor | ProposalAuthor[] | null
}

// Consulta propuestas pendientes de moderación junto con su autor y portada firmada.
// RLS limita la visibilidad total a administradores aprobados.
export async function loadPendingProposals(): Promise<PendingProposal[]> {
  const { data, error } = await supabase
    .from('events')
    .select(
      `
      id,
      title,
      description,
      category,
      cover_path,
      catalog_metadata,
      catalog_image_url,
      external_url,
      quorum,
      status,
      created_by,
      created_at,
      author:profiles!events_created_by_fkey(
        id,
        display_name,
        avatar_url,
        avatar_path,
        color
      )
    `,
    )
    .eq('status', 'pending_approval')
    .order('created_at', { ascending: true })

  if (error) {
    throw new Error(`No se pudieron cargar las propuestas pendientes: ${error.message}`)
  }

  const rows = (data ?? []) as RawPendingProposalRow[]
  const [coverMap, authors] = await Promise.all([
    resolveCoverUrls(rows.map((row) => row.cover_path)),
    resolveMemberAvatars(rows.flatMap(({ author }) => Array.isArray(author) ? author : author ? [author] : [])),
  ])
  const authorsById = new Map(authors.map((author) => [author.id, author]))

  return rows.map((row) => {
    const author = row.created_by ? authorsById.get(row.created_by) ?? null : null
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      category: row.category,
      cover_path: row.cover_path,
      cover_url: eventCoverUrl(row, coverMap),
      catalog_metadata: row.catalog_metadata,
      catalog_image_url: row.catalog_image_url,
      external_url: row.external_url,
      quorum: row.quorum,
      status: row.status,
      created_by: row.created_by,
      created_at: row.created_at,
      author,
    }
  })
}

// Aprueba o rechaza una propuesta pendiente.
// El trigger events_set_approval_metadata asigna approved_by y approved_at en PostgreSQL,
// y la política RLS events_update_pending_creator_or_admin exige is_admin() en servidor.
export async function moderateProposal(input: {
  eventId: string
  decision: 'approved' | 'rejected'
  rejectionReason?: string
}): Promise<void> {
  const trimmedReason = input.rejectionReason?.trim() ?? ''
  if (trimmedReason.length > REJECTION_REASON_MAX_LENGTH) {
    throw new Error(
      `El motivo de rechazo no puede superar los ${REJECTION_REASON_MAX_LENGTH} caracteres.`,
    )
  }

  const payload =
    input.decision === 'approved'
      ? {
          status: 'approved' as const,
          rejection_reason: null,
        }
      : {
          status: 'rejected' as const,
          rejection_reason: trimmedReason || null,
        }

  const { data, error } = await supabase
    .from('events')
    .update(payload)
    .eq('id', input.eventId)
    .eq('status', 'pending_approval')
    .select('id, status')
    .maybeSingle()

  if (error) {
    throw new Error(`No se pudo moderar la propuesta: ${error.message}`)
  }

  if (!data) {
    throw new Error('La propuesta ya fue moderada por otra sesión o dejó de estar pendiente.')
  }
}
