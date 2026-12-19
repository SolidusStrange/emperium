import { supabase } from '../lib/supabase'
import type { ProposalAuthor } from '../types/calendar'
import type { RecommendationCategory } from '../lib/recommendationCategories'
import { loadCatalogItem } from './catalogService'
import { resolveMemberAvatars } from './memberService'

export type RecommendationVote = 'like' | 'dislike'

export interface RecommendationInput {
  category: RecommendationCategory
  genres: string[] | null
  title: string
  description: string
  reason: string
  author_rating: number | null
  external_url: string | null
  cover_url: string | null
}

type Vote = { user_id: string; vote: RecommendationVote }
export interface Recommendation extends RecommendationInput {
  id: string
  created_by: string | null
  recommendation_votes: Vote[]
}

const recommendationFields = 'id, created_by, category, genres, title, description, reason, author_rating, external_url, cover_url, recommendation_votes(user_id, vote)'

export async function loadRecommendations(): Promise<Recommendation[]> {
  const recommendations: Recommendation[] = []
  const batchSize = 100
  for (let offset = 0; ; offset += batchSize) {
    const { data, error } = await supabase.from('recommendations').select(recommendationFields)
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(offset, offset + batchSize - 1)
    if (error) throw new Error('No se pudieron cargar las recomendaciones.')
    recommendations.push(...data as Recommendation[])
    if (data.length < batchSize) return recommendations
  }
}

// Las recomendaciones anteriores guardaban el enlace, pero no los géneros del catálogo.
export async function loadLegacyRecommendationGenres(item: Recommendation): Promise<string[]> {
  const link = item.external_url ?? ''
  const { category } = item
  if (category === 'game') {
    const id = link.match(/^https:\/\/store\.steampowered\.com\/app\/(\d+)(?:[/?#]|$)/i)?.[1]
    return id ? (await loadCatalogItem(category, id)).genres ?? [] : []
  }
  if (category === 'manga') {
    const id = link.match(/^https:\/\/(?:www\.)?myanimelist\.net\/manga\/(\d+)(?:[/?#]|$)/i)?.[1]
    return id ? (await loadCatalogItem(category, id)).genres ?? [] : []
  }
  if (category === 'movie' || category === 'series' || category === 'anime') {
    const match = link.match(/^https:\/\/www\.themoviedb\.org\/(movie|tv)\/(\d+)(?:[-/?#]|$)/i)
    if (match && (match[1] === 'movie') === (category === 'movie')) {
      return (await loadCatalogItem(category, match[2])).genres ?? []
    }
  }
  return []
}

export async function loadRecommendationMembers(): Promise<ProposalAuthor[]> {
  const { data, error } = await supabase.from('profiles')
    .select('id, display_name, avatar_url, avatar_path, color').eq('membership_status', 'approved')
  if (error) throw new Error('No se pudieron cargar los miembros.')
  return resolveMemberAvatars(data)
}

export async function createRecommendation(input: RecommendationInput): Promise<Recommendation> {
  const { data, error } = await supabase.from('recommendations').insert(input)
    .select(recommendationFields).single()
  if (error) throw new Error('No se pudo publicar la recomendación.')
  return data as Recommendation
}

export async function updateRecommendation(id: string, input: RecommendationInput): Promise<Recommendation> {
  const { data, error } = await supabase.from('recommendations').update(input).eq('id', id)
    .select(recommendationFields).maybeSingle()
  if (error || !data) throw new Error('No se pudo actualizar la recomendación.')
  return data as Recommendation
}

export async function deleteRecommendation(id: string) {
  const { data, error } = await supabase.from('recommendations').delete().eq('id', id).select('id').maybeSingle()
  if (error || !data) throw new Error('No se pudo eliminar la recomendación.')
}

export async function setRecommendationVote(id: string, userId: string, vote: RecommendationVote | null) {
  const table = supabase.from('recommendation_votes')
  const { error } = vote
    ? await table.upsert({ recommendation_id: id, user_id: userId, vote },
        { onConflict: 'recommendation_id,user_id' })
    : await table.delete().eq('recommendation_id', id).eq('user_id', userId)
  if (error) throw new Error('No se pudo guardar tu voto.')
}
