import { createClient } from 'npm:@supabase/supabase-js@2'

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export function json(body: unknown, status = 200) {
  return Response.json(body, { status, headers: cors })
}

export class RequestError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

export async function requireMember(req: Request) {
  const authorization = req.headers.get('Authorization')
  const token = authorization?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) throw new RequestError('Inicia sesión nuevamente.', 401)

  const url = Deno.env.get('SUPABASE_URL')!
  const client = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authorization! } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: { user }, error } = await client.auth.getUser(token)
  if (error || !user) throw new RequestError('Inicia sesión nuevamente.', 401)

  const { data: profile, error: profileError } = await client.from('profiles')
    .select('role, membership_status, must_change_password').eq('id', user.id).maybeSingle()
  if (profileError) throw new RequestError('No se pudo comprobar la membresía.', 503)
  if (profile?.membership_status !== 'approved' || profile.must_change_password) {
    throw new RequestError('Tu cuenta no está habilitada para esta operación.', 403)
  }
  return { client, userId: user.id, isAdmin: profile.role === 'admin', url }
}

export function memberEndpoint(
  handler: (body: Record<string, unknown>, member: Awaited<ReturnType<typeof requireMember>>) => Promise<unknown>,
) {
  return async (req: Request) => {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
    if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405)

    try {
      const member = await requireMember(req)
      const body: unknown = await req.json().catch(() => null)
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        throw new RequestError('Solicitud no válida.', 400)
      }
      return json(await handler(body as Record<string, unknown>, member))
    } catch (error) {
      if (error instanceof RequestError) return json({ error: error.message }, error.status)
      console.error('Edge Function:', error instanceof Error ? error.name : 'unknown')
      return json({ error: 'No se pudo completar la operación. Intenta nuevamente.' }, 502)
    }
  }
}
