import type { CatalogItem, CatalogKind, SteamReviewSummary } from '../../supabase/functions/_shared/catalog-types'
import { decodeHtmlEntities } from '../lib/decodeHtmlEntities'
import { invokeMemberFunction } from './edgeService'

const catalogProvider = (kind: CatalogKind) => kind === 'game' ? 'steam' : kind === 'manga' ? 'mal' : 'tmdb'

export function loadSteamReviews(id: string) {
  return invokeMemberFunction<{ reviews: SteamReviewSummary | null }>('catalog', {
    provider: 'steam', kind: 'game', action: 'reviews', value: id,
  })
}

export function searchCatalog(kind: CatalogKind, query: string) {
  return invokeMemberFunction<CatalogItem[]>('catalog', {
    provider: catalogProvider(kind), kind, action: 'search', value: query,
  })
}

export async function loadCatalogItem(kind: CatalogKind, id: string) {
  const item = await invokeMemberFunction<CatalogItem>('catalog', {
    provider: catalogProvider(kind), kind, action: 'details', value: id,
  })
  if (kind === 'game' && item.description) {
    return { ...item, description: decodeHtmlEntities(item.description) }
  }
  return item
}
