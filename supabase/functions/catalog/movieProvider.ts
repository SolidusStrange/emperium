import { RequestError } from '../_shared/member.ts'
import type { CatalogItem } from '../_shared/catalog-types.ts'
import { providerJson } from './provider-http.ts'

interface Movie {
  id: number
  title: string
  original_title?: string
  overview?: string
  release_date?: string
  poster_path?: string
  backdrop_path?: string
  genres?: { name: string }[]
  runtime?: number
  imdb_id?: string
}

function image(path: string | undefined, size: string) {
  return path && /^\/[\w.-]+$/.test(path) ? `https://image.tmdb.org/t/p/${size}${path}` : undefined
}

function normalize(movie: Movie): CatalogItem {
  return {
    provider: 'tmdb',
    externalId: String(movie.id),
    title: movie.title,
    originalTitle: movie.original_title || undefined,
    description: movie.overview || undefined,
    releaseDate: movie.release_date || undefined,
    imageUrl: image(movie.poster_path, 'w500'),
    backdropUrl: image(movie.backdrop_path, 'w780'),
    genres: movie.genres?.map(({ name }) => name),
    runtime: movie.runtime || undefined,
    imdbId: movie.imdb_id || undefined,
    externalUrl: `https://www.themoviedb.org/movie/${movie.id}`,
  }
}

async function tmdb<T>(path: string, params: Record<string, string> = {}) {
  const token = Deno.env.get('TMDB_READ_TOKEN')
  if (!token) throw new RequestError('La búsqueda de películas todavía requiere configurar TMDB.', 503)
  const url = new URL(`https://api.themoviedb.org/3/${path}`)
  url.search = new URLSearchParams({ language: 'es-CL', ...params }).toString()
  return await providerJson<T>(url, { Authorization: `Bearer ${token}`, Accept: 'application/json' })
}

export const movieProvider = {
  async search(query: string): Promise<CatalogItem[]> {
    const rows = /^tt\d{7,12}$/i.test(query)
      ? (await tmdb<{ movie_results?: Movie[] }>(`find/${query.toLowerCase()}`, { external_source: 'imdb_id' })).movie_results
      : (await tmdb<{ results?: Movie[] }>('search/movie', { query, include_adult: 'false', region: 'CL' })).results
    return (rows ?? []).slice(0, 8).map(normalize)
  },

  async details(id: string): Promise<CatalogItem> {
    return normalize(await tmdb<Movie>(`movie/${id}`))
  },
}
