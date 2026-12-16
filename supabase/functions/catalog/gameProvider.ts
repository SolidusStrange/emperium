import { RequestError } from '../_shared/member.ts'
import { isCatalogImage, type CatalogItem, type SteamReviewSummary } from '../_shared/catalog-types.ts'
import { providerJson } from './provider-http.ts'

interface GameDetails {
  type: string
  name: string
  short_description?: string
  header_image?: string
  release_date?: { date?: string; coming_soon?: boolean }
  genres?: { description: string }[]
  developers?: string[]
  publishers?: string[]
  platforms?: Record<string, boolean>
}

function steamUrl(path: string, params: Record<string, string>) {
  const url = new URL(`https://store.steampowered.com/api/${path}`)
  url.search = new URLSearchParams({ l: 'latam', cc: 'cl', ...params }).toString()
  return url
}

function image(url: string | undefined) {
  const withoutQuery = url?.split('?')[0]
  return isCatalogImage('steam', withoutQuery) ? withoutQuery : undefined
}

export async function steamReviews(id: string): Promise<SteamReviewSummary | null> {
  const url = new URL(`https://store.steampowered.com/appreviews/${id}`)
  url.search = new URLSearchParams({ json: '1', filter: 'all', language: 'all', num_per_page: '1' }).toString()
  const result = await providerJson<{ query_summary?: {
    review_score: number; review_score_desc: string; total_positive: number; total_reviews: number
  } }>(url)
  const summary = result.query_summary
  return summary && summary.total_reviews > 0 ? {
    score: summary.review_score, label: summary.review_score_desc,
    positive: summary.total_positive, total: summary.total_reviews,
  } : null
}

export const gameProvider = {
  async search(query: string): Promise<CatalogItem[]> {
    const data = await providerJson<{ items?: { id: number; name: string; tiny_image?: string }[] }>(
      steamUrl('storesearch/', { term: query }),
    )
    return (data.items ?? []).slice(0, 8).map((item) => ({
      provider: 'steam', externalId: String(item.id), title: item.name,
      imageUrl: image(item.tiny_image),
      externalUrl: `https://store.steampowered.com/app/${item.id}/`,
    }))
  },

  async details(id: string): Promise<CatalogItem> {
    const result = await providerJson<Record<string, { success: boolean; data?: GameDetails }>>(
      steamUrl('appdetails', { appids: id }),
    )
    const data = result[id]?.success ? result[id].data : undefined
    if (!data || data.type !== 'game') throw new RequestError('Steam no ofrece detalles de este videojuego.', 404)
    return {
      provider: 'steam', externalId: id, title: data.name,
      description: data.short_description?.replace(/<[^>]*>/g, ''),
      releaseDate: data.release_date?.date || undefined,
      imageUrl: image(data.header_image),
      genres: data.genres?.map(({ description }) => description),
      developer: data.developers,
      publisher: data.publishers,
      platforms: Object.keys(data.platforms ?? {}).filter((platform) => data.platforms?.[platform])
        .map((platform) => ({ windows: 'Windows', mac: 'macOS', linux: 'Linux' })[platform] ?? platform),
      externalUrl: `https://store.steampowered.com/app/${id}/`,
    }
  },
}
