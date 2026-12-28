import { createClient } from 'npm:@supabase/supabase-js@2'
import { dateKey, discordCalendarUrl, discordVotingChannel, snowflake, uuid, when } from '../_shared/discord-voting.ts'
import { json, memberEndpoint, RequestError } from '../_shared/member.ts'

type NoticeKind = 'opened' | 'finished' | 'failed'
const serviceClient = () => createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  {
    auth: { persistSession: false, autoRefreshToken: false },
  },
)

async function sendNotice(roundId: string, kind: NoticeKind, caller?: { userId: string; isAdmin: boolean }) {
  const admin = serviceClient()
  const { data: round, error } = await admin.from('movie_gacha_rounds')
    .select('created_by, host_name, starts_at, status, winner_title, selection_mode').eq('id', roundId).maybeSingle()
  if (error) throw new RequestError('No se pudo consultar el gacha.', 503)
  if (!round) throw new RequestError('No se encontró el gacha.', 404)
  const opening = kind === 'opened'
  if (opening && caller && round.created_by !== caller.userId && !caller.isAdmin) {
    throw new RequestError('No puedes publicar el aviso de apertura de este gacha.', 403)
  }
  const expectedStatus = opening ? 'open' : kind
  if (round.status !== expectedStatus || (opening && Date.parse(round.starts_at) <= Date.now())) {
    throw new RequestError('El estado del gacha cambió.', 409)
  }

  const notice = () => admin.from('movie_gacha_notices')
  const { data: prior, error: priorError } = await notice().select('discord_message_id')
    .eq('round_id', roundId).eq('kind', kind).maybeSingle()
  if (priorError) throw new RequestError('No se pudo consultar el estado del aviso.', 503)
  if (prior?.discord_message_id) return { sent: true }
  if (prior) throw new RequestError('Discord aún no confirmó este aviso. Revisa el canal.', 409)

  const voteUrl = discordCalendarUrl()
  const start = new Date(round.starts_at)
  voteUrl.searchParams.set('gacha', roundId)
  voteUrl.searchParams.set('fecha', dateKey.format(start))
  const { roleId, post } = await discordVotingChannel()
  const { error: claimError } = await notice().insert({ round_id: roundId, kind })
  if (claimError) throw new RequestError('No se pudo reservar el envío del aviso.', claimError.code === '23505' ? 409 : 503)

  const date = when.format(start) + ' (Santiago)'
  const content = {
    opened: {
      summary: round.selection_mode ? 'Hay un gacha abierto. Elige una película pendiente para el sorteo.' : 'Hay un gacha de películas abierto.',
      title: 'Película al azar · Gacha abierto',
      description: (round.host_name || 'Un miembro') + ' propuso ver una película el ' + date + '.',
    },
    finished: {
      summary: 'El gacha ya tiene película ganadora.',
      title: 'Película ganadora · ' + round.winner_title,
      description: 'La película quedó programada para el ' + date + '.',
    },
    failed: {
      summary: 'El gacha quedó inconcluso.',
      title: 'Gacha cerrado sin película ganadora',
      description: 'La ronda para el ' + date + ' terminó sin una película programada.',
    },
  }[kind]
  let response: Response
  try {
    response = await post({
      content: '<@&' + roleId + '> ' + content.summary,
      allowed_mentions: { parse: [], roles: [roleId] },
      nonce: kind.slice(0, 3) + roundId.replaceAll('-', '').slice(0, 22),
      enforce_nonce: true,
      embeds: [{
        title: content.title,
        description: content.description + '\n[' + (opening
          ? round.selection_mode ? 'Elegir mi película' : 'Participar en el gacha'
          : 'Ver resultado en Emperium') + '](' + voteUrl.href + ')',
        url: voteUrl.href,
        color: 0xf3bb66,
      }],
    })
  } catch {
    throw new RequestError('Discord no confirmó el aviso. Revisa el canal.', 504)
  }
  if (!response.ok) {
    if ([400, 401, 403, 404, 429].includes(response.status)) {
      await notice().delete().eq('round_id', roundId).eq('kind', kind)
    }
    throw new RequestError('Discord no aceptó el aviso. Revisa el canal y los permisos del bot.', 502)
  }
  const { id } = await response.json()
  if (typeof id !== 'string' || !snowflake.test(id)) throw new RequestError('Discord no confirmó el aviso. Revisa el canal.', 502)
  const { error: updateError } = await notice().update({ discord_message_id: id }).eq('round_id', roundId).eq('kind', kind)
  if (updateError) throw new RequestError('Se envió el aviso, pero no se pudo registrar su confirmación.', 503)
  return { sent: true }
}

const memberNotice = memberEndpoint(async ({ roundId, kind }, caller) => {
  if (typeof roundId !== 'string' || !uuid.test(roundId) || (kind !== 'opened' && kind !== 'finished' && kind !== 'failed')) {
    throw new RequestError('Aviso de gacha no válido.', 400)
  }
  return await sendNotice(roundId, kind, caller)
})

Deno.serve(async (req) => {
  const jobKey = Deno.env.get('MOVIE_GACHA_JOB_KEY')
  if (req.method !== 'POST' || !jobKey || req.headers.get('Authorization') !== 'Bearer ' + jobKey) {
    return memberNotice(req)
  }
  const { data, error } = await serviceClient().rpc('pending_movie_gacha_notices')
  if (error) return json({ error: 'No se pudieron cargar los avisos pendientes.' }, 503)
  const results = await Promise.allSettled((data as { round_id: string; kind: NoticeKind }[])
    .map(({ round_id, kind }) => sendNotice(round_id, kind)))
  const sent = results.filter((result) => result.status === 'fulfilled').length
  return json({ sent, pending: results.length - sent })
})
