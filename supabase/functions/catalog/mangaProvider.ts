import type { CatalogItem } from '../_shared/catalog-types.ts'
import { isCatalogImage } from '../_shared/catalog-types.ts'
import { providerJson } from './provider-http.ts'

interface Manga {
  mal_id: number
  title: string
  synopsis?: string | null
  images?: { jpg?: { large_image_url?: string; image_url?: string } }
  genres?: { name: string }[]
  published?: { from?: string | null }
}

interface MalManga {
  id: number
  title: string
  main_picture?: { large?: string; medium?: string }
  synopsis?: string
  start_date?: string
  genres?: { name: string }[]
}

function normalizeMal(item: MalManga): CatalogItem {
  const image = item.main_picture?.large ?? item.main_picture?.medium
  return {
    provider: 'mal', externalId: String(item.id), title: item.title,
    description: item.synopsis, releaseDate: item.start_date, genres: item.genres?.map(({ name }) => name),
    imageUrl: isCatalogImage('mal', image) ? image : undefined,
    externalUrl: `https://myanimelist.net/manga/${item.id}`,
  }
}

function normalize(item: Manga): CatalogItem {
  const image = item.images?.jpg?.large_image_url ?? item.images?.jpg?.image_url
  return {
    provider: 'mal', externalId: String(item.mal_id), title: item.title,
    description: item.synopsis ?? undefined,
    genres: item.genres?.map(({ name }) => name),
    releaseDate: item.published?.from?.slice(0, 10),
    imageUrl: isCatalogImage('mal', image) ? image : undefined,
    externalUrl: `https://myanimelist.net/manga/${item.mal_id}`,
  }
}

export const mangaProvider = {
  async search(query: string): Promise<CatalogItem[]> {
    const clientId = Deno.env.get('MAL_CLIENT_ID')
    if (clientId) {
      const url = new URL('https://api.myanimelist.net/v2/manga')
      url.search = new URLSearchParams({ q: query, limit: '8', nsfw: 'false' }).toString()
      const { data } = await providerJson<{ data: { node: MalManga }[] }>(url, { 'X-MAL-CLIENT-ID': clientId })
      return data.map(({ node }) => normalizeMal(node))
    }
    const url = new URL('https://api.jikan.moe/v4/manga')
    url.search = new URLSearchParams({ q: query, limit: '8', sfw: 'true' }).toString()
    const { data } = await providerJson<{ data: Manga[] }>(url)
    return data.map(normalize)
  },
  async details(id: string): Promise<CatalogItem> {
    const clientId = Deno.env.get('MAL_CLIENT_ID')
    if (clientId) {
      const url = new URL(`https://api.myanimelist.net/v2/manga/${id}`)
      url.searchParams.set('fields', 'id,title,main_picture,synopsis,start_date,genres')
      return normalizeMal(await providerJson<MalManga>(url, { 'X-MAL-CLIENT-ID': clientId }))
    }
    const { data } = await providerJson<{ data: Manga }>(new URL(`https://api.jikan.moe/v4/manga/${id}`))
    return normalize(data)
  },
}
