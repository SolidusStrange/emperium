import { supabase } from '../lib/supabase'

export interface MonthlyMemberSettings {
  month_start: string
  member_id: string | null
  image_path: string | null
  used_at: string | null
  revision: string
}

const bucket = supabase.storage.from('calendar-monthly-member')

export async function loadMonthlyMember(month: string): Promise<MonthlyMemberSettings | null> {
  const { data, error } = await supabase.from('calendar_monthly_members')
    .select('month_start, member_id, image_path, used_at, revision').eq('month_start', month).maybeSingle()
  if (error) throw new Error('No se pudo cargar el miembro del mes.')
  return data
}

export async function loadMonthlyMemberImage(path: string) {
  const { data, error } = await bucket.createSignedUrl(path, 3600)
  if (error) throw new Error('No se pudo cargar la foto.')
  return data.signedUrl
}

export async function saveMonthlyMember(
  month: string, current: MonthlyMemberSettings | null, memberId: string, image: File | null, keepImage: boolean,
): Promise<MonthlyMemberSettings> {
  const newPath = image ? crypto.randomUUID() + '.webp' : null
  const path = newPath ?? (keepImage && current?.member_id === memberId ? current.image_path : null)
  if (newPath && image) {
    const { error } = await bucket.upload(newPath, image, { contentType: 'image/webp' })
    if (error) throw new Error('No se pudo subir la foto.')
  }
  const { data, error } = await supabase.rpc('save_calendar_monthly_member', {
    p_month: month, p_member_id: memberId, p_image_path: path, p_revision: current?.revision ?? null,
  })
  if (error || !data) {
    if (newPath) await bucket.remove([newPath])
    throw new Error(error?.message ?? 'No se pudo guardar el miembro del mes.')
  }
  if (current?.image_path && current.image_path !== path) await bucket.remove([current.image_path])
  return data
}

export async function scheduleMonthlyMovie(eventId: string, startsAt: string, duration: number) {
  const { error } = await supabase.rpc('schedule_monthly_member_movie', {
    p_event_id: eventId, p_starts_at: startsAt, p_duration: duration,
  })
  if (error) throw new Error(error.message)
}
