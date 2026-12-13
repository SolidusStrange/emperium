import { RequestError } from '../_shared/member.ts'
import type { CatalogItem } from '../_shared/catalog-types.ts'
import { tmdb, tmdbImage } from './tmdb.ts'

interface TvShow {
  id: number
  name: string
  original_name?: string
  original_language?: string
  origin_country?: string[]
  adult?: boolean
  overview?: string
  first_air_date?: string
  poster_path?: string | null
  backdrop_path?: string | null
  genre_ids?: number[]
  genres?: { id: number; name: string }[]
}

interface TvSearch {
  results?: TvShow[]
  total_pages?: number
}

const ANIMATION_GENRE = 16
const MAX_RESULTS = 8
const MAX_ANIME_PAGES = 3

function normalize(show: TvShow): CatalogItem {
  return {
    provider: 'tmdb',
    externalId: String(show.id),
    title: show.name,
    originalTitle: show.original_name || undefined,
    description: show.overview || undefined,
    releaseDate: show.first_air_date || undefined,
    imageUrl: tmdbImage(show.poster_path, 'w500'),
    backdropUrl: tmdbImage(show.backdrop_path, 'w780'),
    genres: show.genres?.map(({ name }) => name),
    externalUrl: `https://www.themoviedb.org/tv/${show.id}`,
  }
}

export function createTvProvider(animeOnly: boolean) {
  const matches = (show: TvShow) => !show.adult && (!animeOnly || (
    (show.original_language === 'ja' || show.origin_country?.includes('JP')) &&
    (show.genre_ids?.includes(ANIMATION_GENRE) || show.genres?.some(({ id }) => id === ANIMATION_GENRE))
  ))

  return {
    async search(query: string): Promise<CatalogItem[]> {
      if (/^tt\d{7,12}$/i.test(query)) {
        const { tv_results } = await tmdb<{ tv_results?: TvShow[] }>(
          `find/${query.toLowerCase()}`, { external_source: 'imdb_id' },
        )
        return (tv_results ?? []).filter(matches).slice(0, MAX_RESULTS).map(normalize)
      }

      const search = (page: number) => tmdb<TvSearch>('search/tv', { query, include_adult: 'false', page: String(page) })
      const first = await search(1)
      const results = (first.results ?? []).filter(matches)
      if (animeOnly && results.length < MAX_RESULTS && (first.total_pages ?? 1) > 1) {
        const pageCount = Math.min(first.total_pages ?? 1, MAX_ANIME_PAGES)
        const pages = await Promise.allSettled(Array.from({ length: pageCount - 1 }, (_, index) => search(index + 2)))
        for (const page of pages) {
          if (page.status === 'fulfilled') results.push(...(page.value.results ?? []).filter(matches))
        }
      }
      return [...new Map(results.map((show) => [show.id, show])).values()].slice(0, MAX_RESULTS).map(normalize)
    },

    async details(id: string): Promise<CatalogItem> {
      const show = await tmdb<TvShow>(`tv/${id}`)
      if (!matches(show)) throw new RequestError('El resultado no está disponible para esta búsqueda.', 404)
      return normalize(show)
    },
  }
}
