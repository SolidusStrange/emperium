import type { CatalogItem, CatalogProvider } from '../../supabase/functions/_shared/catalog-types'
import { invokeMemberFunction } from './edgeService'

export function searchCatalog(provider: CatalogProvider, query: string) {
  return invokeMemberFunction<CatalogItem[]>('catalog', { provider, action: 'search', value: query })
}

export function loadCatalogItem(provider: CatalogProvider, id: string) {
  return invokeMemberFunction<CatalogItem>('catalog', { provider, action: 'details', value: id })
}
