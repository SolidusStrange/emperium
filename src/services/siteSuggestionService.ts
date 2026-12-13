import { supabase } from '../lib/supabase'

export const SITE_SUGGESTION_MAX_LENGTH = 1000

export interface SiteSuggestion {
  id: string
  created_by: string | null
  body: string
  completed: boolean
  created_at: string
}

export async function loadSiteSuggestions(): Promise<SiteSuggestion[]> {
  const { data, error } = await supabase.from('site_suggestions')
    .select('id, created_by, body, completed, created_at')
    .order('completed')
    .order('completed_at')
    .order('created_at', { ascending: false })
    .order('id')
  if (error) throw new Error(`No se pudo abrir el buzón: ${error.message}`)
  return data
}

export async function createSiteSuggestion(body: string): Promise<SiteSuggestion> {
  const { data, error } = await supabase.from('site_suggestions')
    .insert({ body: body.trim() })
    .select('id, created_by, body, completed, created_at')
    .single()
  if (error) throw new Error(`No se pudo enviar la sugerencia: ${error.message}`)
  return data
}

export async function completeSiteSuggestion(id: string) {
  const { data, error } = await supabase.from('site_suggestions')
    .update({ completed: true })
    .eq('id', id)
    .select('id')
    .maybeSingle()
  if (error) throw new Error(`No se pudo marcar como lista: ${error.message}`)
  if (!data) throw new Error('La sugerencia ya cambió. Vuelve a abrir el buzón para actualizar la lista.')
}
