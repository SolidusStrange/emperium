import { supabase } from '../lib/supabase'

export const RATING_COMMENT_MAX_LENGTH = 1000

export function parseRating(input: string): number {
  const value = input.trim()
  if (!/^(?:[1-9](?:[.,]\d)?|10(?:[.,]0)?)$/.test(value)) {
    throw new Error('Escribe una nota del 1 al 10 con un decimal como máximo.')
  }

  return Number(value.replace(',', '.'))
}

export async function saveActivityRating(eventId: string, userId: string, input: string, comment: string) {
  const rating = parseRating(input)
  const { error } = await supabase.from('event_ratings')
    .upsert({ event_id: eventId, user_id: userId, rating, comment: comment.trim() || null },
      { onConflict: 'event_id,user_id' })
  if (error) throw new Error(`No se pudo guardar la valoración: ${error.message}`)
}
