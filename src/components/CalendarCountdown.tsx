import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ImagePlus, Pencil, Timer, X } from 'lucide-react'
import { formatSantiagoDateTime, isoToSantiagoDateAndTime, santiagoDateTimeToIso } from '../lib/eventHelpers'
import {
  loadCalendarCountdown, loadCountdownImage, saveCalendarCountdown, type CalendarCountdownSettings,
} from '../services/calendarCountdownService'
import AvatarCropDialog from './AvatarCropDialog'
import './CalendarCountdown.css'

function CountdownClock({ endsAt }: { endsAt: string }) {
  const [now, setNow] = useState(() => Date.now())
  const target = Date.parse(endsAt)
  const seconds = Math.max(0, Math.ceil((target - now) / 1000))

  useEffect(() => {
    const timer = window.setInterval(() => {
      const current = Date.now()
      setNow(current)
      if (current >= target) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [target])

  const days = Math.floor(seconds / 86_400)
  const parts = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
  const title = formatSantiagoDateTime(endsAt)
  return (
    <div className="calendar-countdown__clock" title={title}>
      <time dateTime={endsAt}>{title}</time>
      <strong role="timer" aria-label={`Cuenta regresiva hasta ${title}`}>
        {seconds ? <>{days > 0 && days + ' d · '}{parts.map((part) => String(part).padStart(2, '0')).join(':')}</> : 'Finalizado'}
      </strong>
    </div>
  )
}

function CountdownEditor({ settings, imageUrl, onClose, onSaved }: {
  settings: CalendarCountdownSettings
  imageUrl: string | null
  onClose: () => void
  onSaved: (settings: CalendarCountdownSettings) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const initial = settings.ends_at ? isoToSantiagoDateAndTime(settings.ends_at) : null
  const [date, setDate] = useState(initial?.date ?? '')
  const [time, setTime] = useState(initial?.time ?? '00:00')
  const [image, setImage] = useState<File | null>(null)
  const [cropping, setCropping] = useState<File | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { dialog.current?.showModal() }, [])
  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview)
  }, [preview])

  async function save(remove = false) {
    if (saving) return
    setError('')
    setSaving(true)
    try {
      const endsAt = remove ? null : santiagoDateTimeToIso(date, time)
      if (endsAt && Date.parse(endsAt) <= Date.now()) throw new Error('Elige una fecha y hora futuras.')
      onSaved(await saveCalendarCountdown(settings, endsAt, image))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar el contador.')
      setSaving(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void save()
  }

  return (
    <>
      <dialog className="agenda-modal agenda-quick-schedule" ref={dialog} aria-labelledby={id}
        onCancel={(event) => { event.preventDefault(); if (!saving) onClose() }}>
        <header className="agenda-modal__header">
          <h2 id={id}>Configurar cuenta regresiva</h2>
          <button type="button" className="agenda-icon-button" aria-label="Cerrar" disabled={saving} onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <form className="agenda-modal__form" onSubmit={submit}>
          <label className="agenda-modal__field">
            Imagen
            <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={saving}
              onChange={(event) => {
                const file = event.target.files?.[0]
                if (file) setCropping(file)
                event.target.value = ''
              }} />
          </label>
          {(preview || imageUrl) && <img className="calendar-countdown__preview" src={preview ?? imageUrl ?? undefined} alt="Vista previa de la imagen" />}
          <div className="agenda-time-fields">
            <label className="agenda-modal__field">Fecha final
              <input type="date" required disabled={saving} value={date} onChange={(event) => setDate(event.target.value)} />
            </label>
            <label className="agenda-modal__field">Hora de Santiago
              <input type="time" required disabled={saving} value={time} onChange={(event) => setTime(event.target.value)} />
            </label>
          </div>
          {error && <p className="agenda-inline-message agenda-inline-message--error" role="alert">{error}</p>}
          <footer className="agenda-modal__actions calendar-countdown__actions">
            {settings.ends_at && <button type="button" className="agenda-secondary-button" disabled={saving}
              onClick={() => { if (window.confirm('¿Quitar la cuenta regresiva para todos?')) void save(true) }}>Quitar</button>}
            <button type="submit" className="agenda-primary-button" disabled={saving || (!image && !settings.image_path)}>
              {saving ? 'Guardando…' : 'Guardar cuenta regresiva'}
            </button>
          </footer>
        </form>
      </dialog>
      {cropping && <AvatarCropDialog wide file={cropping} onClose={() => setCropping(null)} onSave={async (file) => {
        setImage(file)
        setPreview(URL.createObjectURL(file))
        setCropping(null)
      }} />}
    </>
  )
}

export default function CalendarCountdown({ isAdmin }: { isAdmin: boolean }) {
  const [settings, setSettings] = useState<CalendarCountdownSettings>()
  const [editing, setEditing] = useState<CalendarCountdownSettings | null>(null)
  const [signed, setSigned] = useState<{ path: string; url: string }>()
  const path = settings?.image_path
  const imageUrl = signed?.path === path ? signed?.url ?? null : null

  useEffect(() => {
    let active = true
    function refresh() {
      void loadCalendarCountdown().then((data) => { if (active) setSettings(data) }).catch(() => {})
    }
    refresh()
    window.addEventListener('focus', refresh)
    return () => {
      active = false
      window.removeEventListener('focus', refresh)
    }
  }, [])

  useEffect(() => {
    if (!path) return
    let active = true
    function refresh() {
      if (!path) return
      void loadCountdownImage(path).then((url) => { if (active) setSigned({ path, url }) }).catch(() => {})
    }
    refresh()
    const renewal = window.setInterval(refresh, 55 * 60_000)
    return () => {
      active = false
      window.clearInterval(renewal)
    }
  }, [path])

  if (!settings || (!settings.ends_at && !isAdmin)) return null

  return (
    <div className="calendar-countdown">
      {settings.ends_at && (
        <div className="calendar-countdown__display">
          {imageUrl ? <img src={imageUrl} alt="Imagen de la cuenta regresiva" />
            : <span className="calendar-countdown__placeholder"><Timer size={19} /></span>}
          <CountdownClock endsAt={settings.ends_at} />
        </div>
      )}
      {isAdmin && <button type="button" className={settings.ends_at ? 'agenda-icon-button' : 'agenda-secondary-button calendar-countdown__add'}
        onClick={() => setEditing(settings)} aria-label={settings.ends_at ? 'Editar cuenta regresiva' : 'Añadir cuenta regresiva'}
        title={settings.ends_at ? 'Editar cuenta regresiva' : 'Añadir cuenta regresiva'}>
        {settings.ends_at ? <Pencil size={16} /> : <><ImagePlus size={16} /> Cuenta regresiva</>}
      </button>}
      {isAdmin && editing && <CountdownEditor settings={editing} imageUrl={imageUrl} onClose={() => setEditing(null)}
        onSaved={(updated) => { setSettings(updated); setEditing(null) }} />}
    </div>
  )
}
