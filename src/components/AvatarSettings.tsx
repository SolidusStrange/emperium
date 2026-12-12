import { useId, useState } from 'react'
import { ImagePlus } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { changeAvatar } from '../services/memberService'
import { MemberAvatar } from './MemberIdentity'
import AvatarCropDialog from './AvatarCropDialog'

export default function AvatarSettings() {
  const { profile, refreshProfile } = useAuth()
  const inputId = useId()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [fileToCrop, setFileToCrop] = useState<File | null>(null)
  const [brokenUrl, setBrokenUrl] = useState<string | null>()
  if (!profile) return null
  const current = profile
  const unavailable = (current.avatar_path && !current.avatar_url) ||
    (current.avatar_url && current.avatar_url === brokenUrl)

  async function save(file: File | null) {
    setBusy(true)
    setMessage('')
    try {
      await changeAvatar(current.id, current.avatar_path, file)
      await refreshProfile({ background: true })
      setMessage(file ? 'Avatar actualizado.' : 'Avatar eliminado.')
      setFileToCrop(null)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="avatar-settings" aria-busy={busy}>
      <MemberAvatar member={current} onImageError={setBrokenUrl} />
      <input
        id={inputId} className="visually-hidden" type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={busy}
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) setFileToCrop(file)
        }}
      />
      <label className="secondary-button" htmlFor={inputId}><ImagePlus size={16} /> {busy ? 'Guardando…' : 'Cambiar avatar'}</label>
      {(current.avatar_path || current.avatar_url) && (
        <button className="secondary-button" type="button" disabled={busy} onClick={() => {
          void save(null).catch((error: Error) => setMessage(error.message))
        }}>Quitar</button>
      )}
      {unavailable ? <small role="status">No se pudo mostrar el avatar guardado.</small>
        : message && <small role="status">{message}</small>}
      {fileToCrop && <AvatarCropDialog file={fileToCrop} onClose={() => setFileToCrop(null)} onSave={save} />}
    </div>
  )
}
