import { memberEndpoint, RequestError } from '../_shared/member.ts'
import type { CatalogItem, SteamReviewSummary } from '../_shared/catalog-types.ts'
import { gameProvider, steamReviews } from './gameProvider.ts'
import { mangaProvider } from './mangaProvider.ts'
import { movieProvider } from './movieProvider.ts'

import { createTvProvider } from './tvProvider.ts'

const providers = {
  movie: movieProvider,
  series: createTvProvider(false),
  anime: createTvProvider(true),
  game: gameProvider,
  manga: mangaProvider,
}
const cache = new Map<string, { result: CatalogItem | CatalogItem[] | { reviews: SteamReviewSummary | null }; expires: number }>()

Deno.serve(memberEndpoint(async (body) => {
  const { provider, kind, action, value } = body
  if ((provider !== 'tmdb' && provider !== 'steam' && provider !== 'mal') || typeof value !== 'string') {
    throw new RequestError('Solicitud de catálogo no válida.', 400)
  }
  if (kind !== undefined && (provider === 'tmdb'
    ? kind !== 'movie' && kind !== 'series' && kind !== 'anime'
    : provider === 'steam' ? kind !== 'game' : kind !== 'manga')) {
    throw new RequestError('Categoría de catálogo no válida.', 400)
  }
  const catalog = provider === 'steam' ? 'game' : provider === 'mal' ? 'manga' : kind === 'series' || kind === 'anime' ? kind : 'movie'
  const term = value.trim()
  if (action === 'search' ? term.length < 2 || term.length > 100 : (action !== 'details' && !(action === 'reviews' && catalog === 'game')) || !/^\d{1,12}$/.test(term)) {
    throw new RequestError('Consulta de catálogo no válida.', 400)
  }

  const key = JSON.stringify([catalog, action, term.toLowerCase()])
  const existing = cache.get(key)
  if (existing && existing.expires > Date.now()) return existing.result

  const adapter = providers[catalog]
  const result = action === 'reviews' ? { reviews: await steamReviews(term) }
    : action === 'search' ? await adapter.search(term) : await adapter.details(term)
  if (cache.size >= 128 && !cache.has(key)) {
    const oldest = cache.keys().next().value
    if (oldest) cache.delete(oldest)
  }
  cache.set(key, { result, expires: Date.now() + 300_000 })
  return result
}))
