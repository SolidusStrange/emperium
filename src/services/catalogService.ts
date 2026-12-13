import type { CatalogItem, CatalogKind } from '../../supabase/functions/_shared/catalog-types'
import { invokeMemberFunction } from './edgeService'

export function searchCatalog(kind: CatalogKind, query: string) {
  return invokeMemberFunction<CatalogItem[]>('catalog', {
    provider: kind === 'game' ? 'steam' : 'tmdb', kind, action: 'search', value: query,
  })
}

export function loadCatalogItem(kind: CatalogKind, id: string) {
  return invokeMemberFunction<CatalogItem>('catalog', {
    provider: kind === 'game' ? 'steam' : 'tmdb', kind, action: 'details', value: id,
  })
}
