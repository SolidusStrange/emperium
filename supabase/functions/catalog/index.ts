import { memberEndpoint, RequestError } from '../_shared/member.ts'
import type { CatalogItem } from '../_shared/catalog-types.ts'
import { gameProvider } from './gameProvider.ts'
import { movieProvider } from './movieProvider.ts'

const providers = { tmdb: movieProvider, steam: gameProvider }
const cache = new Map<string, { result: CatalogItem | CatalogItem[]; expires: number }>()

Deno.serve(memberEndpoint(async (body) => {
  const { provider, action, value } = body
  if ((provider !== 'tmdb' && provider !== 'steam') || typeof value !== 'string') {
    throw new RequestError('Solicitud de catálogo no válida.', 400)
  }
  const term = value.trim()
  if (action === 'search' ? term.length < 2 || term.length > 100 : action !== 'details' || !/^\d{1,12}$/.test(term)) {
    throw new RequestError('Consulta de catálogo no válida.', 400)
  }

  const key = JSON.stringify([provider, action, term.toLowerCase()])
  const existing = cache.get(key)
  if (existing && existing.expires > Date.now()) return existing.result

  const adapter = providers[provider]
  const result = action === 'search' ? await adapter.search(term) : await adapter.details(term)
  if (cache.size >= 128 && !cache.has(key)) {
    const oldest = cache.keys().next().value
    if (oldest) cache.delete(oldest)
  }
  cache.set(key, { result, expires: Date.now() + 300_000 })
  return result
}))
