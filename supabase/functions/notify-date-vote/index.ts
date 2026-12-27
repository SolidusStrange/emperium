import { createClient } from 'npm:@supabase/supabase-js@2'
import { dateKey, discordCalendarUrl, discordVotingChannel, snowflake, uuid, when } from '../_shared/discord-voting.ts'
import { memberEndpoint, RequestError } from '../_shared/member.ts'

Deno.serve(memberEndpoint(async ({ optionId, reminderId }, { client, userId, isAdmin, url }) => {
  const isReminder = reminderId !== undefined
  if (isReminder && !isAdmin) throw new RequestError('Solo un administrador puede reenviar el aviso.', 403)
  if (isReminder && (typeof reminderId !== 'string' || !uuid.test(reminderId))) {
    throw new RequestError('Reenvío no válido.', 400)
  }
  if (typeof optionId !== 'string' || !uuid.test(optionId)) throw new RequestError('Fecha de votación no válida.', 400)
  const { data: option, error: optionError } = await client.from('event_date_options')
    .select('event_id, starts_at, proposed_by, status').eq('id', optionId).maybeSingle()
  if (optionError) throw new RequestError('No se pudo consultar la fecha.', 503)
  if (!option) throw new RequestError('No se encontró la fecha.', 404)
  if (!isReminder && option.proposed_by !== userId) {
    throw new RequestError('Solo quien propuso la fecha puede enviar su aviso.', 403)
  }
  if (option.status !== 'open' || Date.parse(option.starts_at) <= Date.now()) {
    throw new RequestError('La fecha ya no está abierta a votación.', 409)
  }

  const [{ data: event, error: eventError }, { data: proposer, error: profileError }] = await Promise.all([
    client.from('events').select('title, status, schedule_state, voting_closes_at').eq('id', option.event_id).maybeSingle(),
    option.proposed_by ? client.from('profiles').select('display_name').eq('id', option.proposed_by).maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ])
  if (eventError || profileError) throw new RequestError('No se pudo consultar la actividad.', 503)
  if (event?.status !== 'approved' || event.schedule_state !== 'unscheduled'
    || (event.voting_closes_at && Date.parse(event.voting_closes_at) <= Date.now())) {
    throw new RequestError('La actividad ya no está abierta a votación.', 409)
  }

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const notices = () => admin.from('date_vote_discord_notices')
  if (!isReminder) {
    const { data: prior, error: noticeError } = await notices().select('discord_message_id').eq('option_id', optionId).maybeSingle()
    if (noticeError) throw new RequestError('No se pudo consultar el estado del aviso.', 503)
    if (prior?.discord_message_id) return { sent: true }
    if (prior) throw new RequestError('El aviso ya está en curso o quedó pendiente de confirmación.', 409)
  }

  const { roleId, post } = await discordVotingChannel()

  const start = new Date(option.starts_at)
  const voteUrl = discordCalendarUrl()
  voteUrl.searchParams.set('votar', optionId)
  voteUrl.searchParams.set('fecha', dateKey.format(start))
  if (!isReminder) {
    const { error: claimError } = await notices().insert({ option_id: optionId })
    if (claimError?.code === '23505') throw new RequestError('El aviso ya está en curso.', 409)
    if (claimError) throw new RequestError('No se pudo preparar el aviso de Discord.', 503)
  }

  let response: Response
  try {
    response = await post({
      content: `<@&${roleId}> Hay una fecha nueva esperando sus votos.`,
      allowed_mentions: { parse: [], roles: [roleId] },
      nonce: (typeof reminderId === 'string' ? reminderId : optionId).replaceAll('-', '').slice(0, 24),
      enforce_nonce: true,
      embeds: [{
        title: `Votación abierta · ${event.title}`,
        description: `${proposer?.display_name || 'Un miembro'} propuso el ${when.format(start)} (Santiago).\n[Ir a votar en Emperium](${voteUrl.href})`,
        url: voteUrl.href,
        color: 0xa998e8,
      }],
    })
  } catch {
    throw new RequestError('Discord no confirmó el aviso. Revisa el canal.', 504)
  }

  if (!response.ok) {
    if (!isReminder && [400, 401, 403, 404, 429].includes(response.status)) {
      await notices().delete().eq('option_id', optionId)
    }
    throw new RequestError('Discord no aceptó el aviso. Revisa el canal y los permisos del bot.', 502)
  }

  const { id } = await response.json()
  if (typeof id !== 'string' || !snowflake.test(id)) throw new RequestError('Discord no confirmó el aviso. Revisa el canal.', 502)
  if (isReminder) return { sent: true }
  const { error } = await notices().update({ discord_message_id: id }).eq('option_id', optionId)
  if (error) throw new RequestError('Se envió el aviso, pero no se pudo registrar la confirmación.', 503)
  return { sent: true }
}))
