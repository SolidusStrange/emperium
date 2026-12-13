import { RequestError } from '../_shared/member.ts'
import { providerJson } from './provider-http.ts'

export function tmdbImage(path: string | null | undefined, size: 'w500' | 'w780') {
  return path && /^\/[\w.-]+$/.test(path) ? `https://image.tmdb.org/t/p/${size}${path}` : undefined
}

export async function tmdb<T>(path: string, params: Record<string, string> = {}) {
  const token = Deno.env.get('TMDB_READ_TOKEN')
  if (!token) throw new RequestError('La búsqueda requiere configurar TMDB.', 503)
  const url = new URL(`https://api.themoviedb.org/3/${path}`)
  url.search = new URLSearchParams({ language: 'es-CL', ...params }).toString()
  return await providerJson<T>(url, { Authorization: `Bearer ${token}`, Accept: 'application/json' })
}
