import { compressAvatarImage } from '../lib/imageProcessing'
import { supabase } from '../lib/supabase'

const bucket = supabase.storage.from('member-avatars')

export async function resolveMemberAvatars<T extends { avatar_path?: string | null; avatar_url: string | null }>(
  members: T[],
): Promise<T[]> {
  const paths = [...new Set(members.flatMap(({ avatar_path }) => avatar_path ? [avatar_path] : []))]
  if (!paths.length) return members

  const { data } = await bucket.createSignedUrls(paths, 3600)
  const urls = new Map(data?.flatMap(({ path, signedUrl }) => path && signedUrl ? [[path, signedUrl]] : []))
  return members.map((member) => ({
    ...member,
    avatar_url: (member.avatar_path && urls.get(member.avatar_path)) || member.avatar_url,
  }))
}

export async function changeAvatar(userId: string, currentPath: string | null, file: File | null) {
  let path: string | null = null
  if (file) {
    const image = await compressAvatarImage(file)
    path = `${userId}/${crypto.randomUUID()}.${image.extension}`
    const { error } = await bucket.upload(path, image.blob, { contentType: image.mimeType })
    if (error) throw new Error(`No se pudo subir el avatar: ${error.message}`)
    const { data: signed, error: signingError } = await bucket.createSignedUrl(path, 3600)
    if (signingError || !signed?.signedUrl) {
      await bucket.remove([path])
      throw new Error('No se pudo obtener acceso a la imagen del avatar. Intenta nuevamente.')
    }
  }

  let request = supabase.from('profiles').update({ avatar_path: path, avatar_url: null }).eq('id', userId)
  request = currentPath ? request.eq('avatar_path', currentPath) : request.is('avatar_path', null)
  const { data, error } = await request.select('id').maybeSingle()
  if (error || !data) {
    if (path) await bucket.remove([path])
    throw new Error(error?.message ?? 'El avatar cambió en otra sesión. Actualiza el perfil e intenta nuevamente.')
  }
  if (currentPath?.startsWith(`${userId}/`)) await bucket.remove([currentPath])
}
