/*
 * Cliente público de Supabase para el navegador.
 * VITE_SUPABASE_PUBLISHABLE_KEY puede estar en el frontend; NUNCA coloques
 * aquí service_role / sb_secret. Las operaciones privilegiadas viven en Edge Functions.
 */


import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

if (!supabaseUrl || !supabasePublishableKey) {
  throw new Error('Faltan las variables de entorno de Supabase')
}

export const supabase = createClient(
  supabaseUrl,
  supabasePublishableKey
)
