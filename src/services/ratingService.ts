import { supabase } from '../lib/supabase'

export async function saveActivityRating(eventId: string, userId: string, rating: number) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 10) {
    throw new Error('Elige una nota entera del 1 al 10.')
  }
  const { error } = await supabase.from('event_ratings')
    .upsert({ event_id: eventId, user_id: userId, rating }, { onConflict: 'event_id,user_id' })
  if (error) throw new Error(`No se pudo guardar la valoración: ${error.message}`)
}
