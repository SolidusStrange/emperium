import { createClient } from 'npm:@supabase/supabase-js@2'
import { isCatalogImage } from '../_shared/catalog-types.ts'
import { memberEndpoint, RequestError } from '../_shared/member.ts'

const snowflake = /^[0-9]{17,20}$/
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const dayFormat = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', dateStyle: 'full',
})
const timeFormat = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const unconfirmed = 'Discord no confirmó la publicación. Pide a un administrador que revise el canal antes de volver a publicar.'

function eventLink(value: string | null) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : undefined
  } catch {
    return undefined
  }
}

Deno.serve(memberEndpoint(async ({ eventId }, { client, userId, isAdmin, url }) => {
  if (typeof eventId !== 'string' || !uuid.test(eventId)) throw new RequestError('Actividad no válida.', 400)
  const { data: event, error: eventError } = await client.from('events')
    .select('id, title, description, cover_path, catalog_image_url, catalog_metadata, external_url, location, starts_at, ends_at, status, schedule_state, coordination_status, created_by, discord_channel_id, discord_message_id')
    .eq('id', eventId).maybeSingle()
  if (eventError) throw new RequestError('No se pudo consultar la actividad.', 503)
  if (!event) throw new RequestError('Actividad no encontrada.', 404)
  if (!isAdmin && event.created_by !== userId) {
    throw new RequestError('Solo el creador o un administrador puede publicar esta actividad.', 403)
  }
  if (event.status !== 'approved' || event.schedule_state !== 'scheduled' || event.coordination_status !== 'finalized'
    || !event.starts_at || !event.ends_at) {
    throw new RequestError('La actividad debe tener una coordinación finalizada.', 409)
  }

  const token = Deno.env.get('DISCORD_BOT_TOKEN')
  const channelId = event.discord_channel_id ?? Deno.env.get('DISCORD_CHANNEL_ID')
  if (!token || !channelId || !snowflake.test(channelId)) {
    throw new RequestError('Discord todavía requiere configurar el bot y el canal.', 503)
  }

  const start = new Date(event.starts_at)
  const end = new Date(event.ends_at)
  const day = dayFormat.format(start)
  const endDay = dayFormat.format(end)
  const embed = {
    title: event.title.slice(0, 256),
    description: event.description?.slice(0, 4096) || undefined,
    url: eventLink(event.external_url),
    color: 0xa998e8,
    fields: [
      { name: 'Fecha', value: day === endDay ? day : `${day} – ${endDay}` },
      { name: 'Horario (Santiago)', value: `${timeFormat.format(start)} – ${timeFormat.format(end)}`, inline: true },
      { name: 'Ubicación', value: event.location?.slice(0, 200) || 'Por confirmar', inline: true },
    ],
    image: undefined as { url: string } | undefined,
    footer: { text: `Agenda Social · ${eventId}` },
  }

  let attachment: { file: Blob; name: string } | undefined
  if (event.cover_path) {
    // Descarga a través de la sesión del publicador. Discord recibe una copia de la portada.
    const { data, error } = await client.storage.from('event-covers').download(event.cover_path)
    const extension = data && ({ 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' } as Record<string, string>)[data.type]
    if (error || !data || !extension || data.size > 2_097_152) {
      throw new RequestError('No se pudo adjuntar la portada de esta actividad.', 409)
    }
    attachment = { file: data, name: `portada.${extension}` }
    embed.image = { url: `attachment://${attachment.name}` }
  } else if (isCatalogImage(event.catalog_metadata?.provider, event.catalog_image_url)) {
    embed.image = { url: event.catalog_image_url }
  }

  const messageId = event.discord_message_id
  const payload = {
    embeds: [embed],
    allowed_mentions: { parse: [] },
    attachments: attachment ? [{ id: 0, filename: attachment.name }] : [],
  }
  let body: string | FormData
  const headers: Record<string, string> = { Authorization: `Bot ${token}` }
  if (attachment) {
    body = new FormData()
    body.set('payload_json', JSON.stringify(payload))
    body.set('files[0]', attachment.file, attachment.name)
  } else {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(payload)
  }

  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const claim = crypto.randomUUID()
  if (!messageId) {
    const { data: claimed, error } = await admin.from('events')
      .update({ discord_publish_claim: claim, discord_channel_id: channelId })
      .eq('id', eventId).eq('status', 'approved').eq('schedule_state', 'scheduled').eq('coordination_status', 'finalized')
      .is('discord_message_id', null).is('discord_publish_claim', null).select('id').maybeSingle()
    if (error) throw new RequestError('No se pudo preparar la publicación.', 503)
    if (!claimed) throw new RequestError('Hay una publicación en curso o pendiente de revisión. Actualiza el calendario antes de volver a intentar.', 409)
  }

  let response: Response
  try {
    const path = `https://discord.com/api/v10/channels/${channelId}/messages${messageId ? `/${messageId}` : ''}`
    response = await fetch(path, { method: messageId ? 'PATCH' : 'POST', headers, body, signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new RequestError(messageId ? 'Discord no respondió. Puedes volver a intentar la actualización.' : unconfirmed, 504)
  }

  if (!response.ok) {
    const safeToRelease = [400, 401, 403, 404, 413, 429].includes(response.status)
    if (!messageId && !safeToRelease) throw new RequestError(unconfirmed, 502)
    if (!messageId) {
      const { error } = await admin.from('events').update({ discord_publish_claim: null, discord_channel_id: null })
        .eq('id', eventId).eq('discord_publish_claim', claim)
      if (error) throw new RequestError('La publicación requiere revisión antes de reintentar.', 503)
    }
    if (response.status === 429) throw new RequestError('Discord recibió demasiadas solicitudes. Espera un momento.', 429)
    if (messageId && response.status === 404) throw new RequestError('No se encontró el mensaje original de Discord.', 404)
    throw new RequestError('Discord rechazó el mensaje. Revisa el canal, el token y los permisos del bot.', 502)
  }

  if (messageId) return { messageId, updated: true }
  const published = await response.json().catch(() => null)
  if (typeof published?.id !== 'string' || !snowflake.test(published.id) || published.channel_id !== channelId) {
    throw new RequestError(unconfirmed, 502)
  }

  const { data: saved, error: saveError } = await admin.from('events')
    .update({ discord_message_id: published.id, discord_publish_claim: null })
    .eq('id', eventId).eq('discord_publish_claim', claim).select('id').maybeSingle()
  if (saveError || !saved) throw new RequestError(unconfirmed, 502)
  return { messageId: published.id, updated: false }
}))
