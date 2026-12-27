import { RequestError } from './member.ts'

export const snowflake = /^[0-9]{17,20}$/
export const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const when = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago', dateStyle: 'full', timeStyle: 'short',
})
export const dateKey = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit',
})

export function discordCalendarUrl() {
  return new URL(Deno.env.get('EMPERIUM_CALENDAR_URL') ?? 'https://solidusstrange.github.io/emperium/calendar')
}

export async function discordVotingChannel() {
  const token = Deno.env.get('DISCORD_BOT_TOKEN')
  const channelId = Deno.env.get('DISCORD_VOTING_CHANNEL_ID') ?? '1582754395177750669'
  if (!token || !snowflake.test(channelId)) throw new RequestError('Configura el bot y el canal de votaciones de Discord.', 503)
  const headers = { Authorization: 'Bot ' + token, 'Content-Type': 'application/json' }
  const discord = (path: string, body?: Record<string, unknown>) => fetch('https://discord.com/api/v10/' + path, {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(5500),
  })
  const channel = await discord('channels/' + channelId)
  if (!channel.ok) throw new RequestError('El bot no puede acceder al canal de votaciones.', 502)
  const { guild_id: guildId } = await channel.json()
  if (typeof guildId !== 'string' || !snowflake.test(guildId)) throw new RequestError('El canal debe pertenecer al servidor.', 502)
  const roles = await discord('guilds/' + guildId + '/roles')
  if (!roles.ok) throw new RequestError('No se pudieron consultar los roles de Discord.', 502)
  const matches = (await roles.json() as { name: string; id: string }[])
    .filter((role) => role.name.trim().toLowerCase() === 'guild' && role.id !== guildId && snowflake.test(role.id))
  if (matches.length !== 1) throw new RequestError('El servidor debe tener un único rol llamado guild.', 503)
  return {
    roleId: matches[0].id,
    post: (body: Record<string, unknown>) => discord('channels/' + channelId + '/messages', body),
  }
}
