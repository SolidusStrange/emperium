import { FunctionsHttpError } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'

export async function invokeMemberFunction<T>(name: string, body: Record<string, string>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(name, { body })
  if (error instanceof FunctionsHttpError) {
    const result = await (error.context as Response).json().catch(() => null)
    if (typeof result?.error === 'string') throw new Error(result.error)
  }
  if (name === 'catalog' && error) {
    throw new Error('No pudimos conectar con el catálogo. Puedes completar la sugerencia manualmente.')
  }
  if (error || data == null) throw new Error('El servicio no está disponible. Intenta nuevamente.')
  return data
}
