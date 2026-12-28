import { supabase } from '../lib/supabase'
import { invokeMemberFunction } from './edgeService'
import { eventCoverUrl, resolveCoverUrls } from './proposalService'

export type MovieGachaNotice = 'opened' | 'finished' | 'failed'

export interface MovieGachaRound {
  id: string
  created_by: string | null
  host_name: string | null
  starts_at: string
  status: 'open' | 'finished' | 'failed'
  selection_mode?: boolean
  entry_movie_ids?: string[] | null
  winner_id: string | null
  winner_title: string | null
  opening_sent: boolean
  result_sent: boolean
  results: { id: string; title: string; draw_count: number; is_mine: boolean; eligible: boolean; member_ids: string[] }[]
}

export interface MovieGachaBoard {
  round: MovieGachaRound | null
  can_start: boolean
  choices?: { id: string; title: string }[]
}

export interface MovieGachaCardDetails {
  title: string
  description: string | null
  coverUrl: string | null
}

export async function loadMovieGachaCard(eventId: string): Promise<MovieGachaCardDetails | null> {
  const { data, error } = await supabase.from('events')
    .select('title, description, cover_path, catalog_metadata, catalog_image_url').eq('id', eventId).maybeSingle()
  if (error || !data) return null
  const covers = await resolveCoverUrls([data.cover_path])
  return { title: data.title, description: data.description, coverUrl: eventCoverUrl(data, covers) }
}

export async function loadMovieGacha(roundId: string | null): Promise<MovieGachaBoard> {
  const { data, error } = await supabase.rpc('movie_gacha_board', { p_round_id: roundId })
  if (error) throw new Error(error.message)
  return data
}

export async function startMovieGacha(startsAt: string, duration: number): Promise<string> {
  const { data, error } = await supabase.rpc('start_movie_gacha', { p_starts_at: startsAt, p_duration: duration })
  if (error) throw new Error(error.message)
  return data
}

export async function playMovieGacha(roundId: string, finish = false): Promise<string | null> {
  const { data, error } = await supabase.rpc(finish ? 'finish_movie_gacha' : 'draw_movie_gacha', { p_round_id: roundId })
  if (error) throw new Error(error.message)
  return data
}

export async function chooseGachaMovie(roundId: string, movieId: string): Promise<void> {
  const { error } = await supabase.rpc('choose_movie_gacha', { p_round_id: roundId, p_movie_id: movieId })
  if (error) throw new Error(error.message)
}

export async function notifyMovieGacha(roundId: string, kind: MovieGachaNotice): Promise<void> {
  const { sent } = await invokeMemberFunction<{ sent: boolean }>('notify-movie-gacha', { roundId, kind })
  if (!sent) throw new Error('Discord aún no confirmó el aviso.')
}
