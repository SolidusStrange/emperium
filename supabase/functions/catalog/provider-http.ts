import { RequestError } from '../_shared/member.ts'

export async function providerJson<T>(url: URL, headers?: HeadersInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, { headers, signal: AbortSignal.timeout(6500) })
  } catch {
    throw new RequestError('El catálogo tardó demasiado en responder.', 504)
  }
  if (response.status === 429) throw new RequestError('El catálogo recibió demasiadas consultas. Espera un momento.', 429)
  if (response.status === 404) throw new RequestError('El título ya no está disponible en el catálogo.', 404)
  if (!response.ok) throw new RequestError('El catálogo está temporalmente fuera de servicio.', 502)
  return await response.json() as T
}
