import { useState, type CSSProperties } from 'react'
import type { ProposalAuthor } from '../types/calendar'

import { memberColor } from '../lib/memberColors'

function avatarImageUrl(value: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password
      ? url.href : null
  } catch {
    return null
  }
}

export function MemberAvatar({ member, size = 'normal', onImageError }: {
  member: Pick<ProposalAuthor, 'avatar_url' | 'display_name' | 'color'>
  size?: 'normal' | 'small'
  onImageError?: (avatarUrl: string | null) => void
}) {
  const [brokenUrl, setBrokenUrl] = useState<string>()
  const url = avatarImageUrl(member.avatar_url)
  const color = memberColor(member)
  const [r, g, b] = (color.slice(1).match(/../g) ?? []).map((channel) => Number.parseInt(channel, 16))
  const foreground = r * .299 + g * .587 + b * .114 > 145 ? 'var(--agenda-on-accent)' : 'var(--agenda-text)'
  const initials = member.display_name.trim().split(/\s+/).slice(0, 2)
    .map((part) => Array.from(part)[0]?.toLocaleUpperCase('es')).join('') || '?'

  return (
    <span className={`member-avatar is-${size}`} style={{ backgroundColor: color, color: foreground }} aria-hidden="true">
      {url && url !== brokenUrl ? <img alt="" src={url} onError={() => {
        setBrokenUrl(url)
        onImageError?.(member.avatar_url)
      }} /> : initials}
    </span>
  )
}

export default function MemberIdentity({ member, status, bar = false }: {
  member: ProposalAuthor
  status?: string
  bar?: boolean
}) {
  return (
    <span className="member-identity" style={{ '--member-color': memberColor(member) } as CSSProperties}>
      <MemberAvatar member={member} size="small" />
      <span className="member-identity__name" title={member.display_name}>{member.display_name}</span>
      {bar && <span className="member-identity__bar" aria-hidden="true" />}
      {status && <span className="member-identity__status">{status}</span>}
    </span>
  )
}

export function MemberResponses({ members, answers }: {
  members: ReadonlyMap<string, ProposalAuthor>
  answers: ReadonlyMap<string, string>
}) {
  const sorted = [...members.values()].sort((a, b) => Number(answers.has(b.id)) - Number(answers.has(a.id)))
  return (
    <ul className="member-responses">
      {sorted.map((member) => (
        <li key={member.id}><MemberIdentity member={member} bar status={answers.get(member.id) ?? 'Sin respuesta'} /></li>
      ))}
    </ul>
  )
}
