import type { CatalogItem, CatalogKind, SteamReviewSummary } from '../../supabase/functions/_shared/catalog-types'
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

export function loadCatalogItem(kind: CatalogKind, id: string) {
  return invokeMemberFunction<CatalogItem>('catalog', {
    provider: catalogProvider(kind), kind, action: 'details', value: id,
  })
}
