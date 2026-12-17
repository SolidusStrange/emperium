import { supabase } from '../lib/supabase'

const fields = 'image_path, ends_at, revision'
const bucket = supabase.storage.from('calendar-countdown')

export interface CalendarCountdownSettings {
  image_path: string | null
  ends_at: string | null
  revision: string
}

export async function loadCalendarCountdown(): Promise<CalendarCountdownSettings> {
  const { data, error } = await supabase.from('calendar_countdown').select(fields).eq('id', true).single()
  if (error) throw new Error('No se pudo cargar la cuenta regresiva.')
  return data
}

export async function loadCountdownImage(path: string) {
  const { data, error } = await bucket.createSignedUrl(path, 3600)
  if (error) throw new Error('No se pudo cargar la imagen de la cuenta regresiva.')
  return data.signedUrl
}

export async function saveCalendarCountdown(
  current: CalendarCountdownSettings,
  endsAt: string | null,
  image: File | null,
): Promise<CalendarCountdownSettings> {
  const newPath = image && endsAt ? crypto.randomUUID() + '.webp' : null
  const path = endsAt ? newPath ?? current.image_path : null
  if (endsAt && !path) throw new Error('Elige y ajusta una imagen.')
  if (newPath && image) {
    const { error } = await bucket.upload(newPath, image, { contentType: 'image/webp' })
    if (error) throw new Error('No se pudo subir la imagen.')
  }

  const { data, error } = await supabase.from('calendar_countdown')
    .update({ image_path: path, ends_at: endsAt, revision: crypto.randomUUID() })
    .eq('id', true).eq('revision', current.revision).select(fields).maybeSingle()
  if (error || !data) {
    // Storage conserva la imagen si la publicación sí alcanzó a guardarse.
    if (newPath) await bucket.remove([newPath])
    throw new Error(error ? 'No se pudo guardar la cuenta regresiva.' : 'Otro administrador hizo un cambio. Vuelve a abrir el editor.')
  }
  if (current.image_path && current.image_path !== path) await bucket.remove([current.image_path])
  return data
}
