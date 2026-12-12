export function memberColor(member: { color: string | null }) {
  return member.color && /^#[0-9a-f]{6}$/i.test(member.color) ? member.color : '#a7b6c9'
}
