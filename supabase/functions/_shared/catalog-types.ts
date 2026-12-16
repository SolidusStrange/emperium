export type CatalogProvider = 'tmdb' | 'steam' | 'mal'
export type CatalogKind = 'movie' | 'series' | 'anime' | 'manga' | 'game'

export interface SteamReviewSummary {
  score: number
  label: string
  positive: number
  total: number
}

export interface CatalogMetadata {
  provider: CatalogProvider
  externalId: string
  originalTitle?: string
  releaseDate?: string
  genres?: string[]
  runtime?: number
  developer?: string[]
  publisher?: string[]
  platforms?: string[]
  backdropUrl?: string
  imdbId?: string
}

export interface CatalogItem extends CatalogMetadata {
  title: string
  description?: string
  imageUrl?: string
  externalUrl: string
}

// Solo se aceptan URLs de imágenes emitidas por los adaptadores.
export function isCatalogImage(provider: unknown, url: unknown): url is string {
  if (typeof url !== 'string') return false
  if (provider === 'mal') return /^https:\/\/cdn\.myanimelist\.net\/images\/[\w./-]+$/.test(url)
  return provider === 'tmdb'
    ? /^https:\/\/image\.tmdb\.org\/t\/p\/(w185|w500|w780)\/[\w.-]+$/.test(url)
    : provider === 'steam' &&
      /^https:\/\/(shared\.(?:akamai|fastly|cloudflare)\.steamstatic\.com|cdn\.(?:akamai|fastly|cloudflare)\.steamstatic\.com|(?:shared|cdn)\.steamstatic\.com)\/(?:store_item_assets\/steam\/)?apps\/\d+\/[\w./-]+$/.test(url)
}
