import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Pencil, Star, X } from 'lucide-react'
import { isoToSantiagoDateAndTime, santiagoDateTimeToIso } from '../lib/eventHelpers'
import {
  loadMonthlyMember, loadMonthlyMemberImage, saveMonthlyMember, scheduleMonthlyMovie, type MonthlyMemberSettings,
} from '../services/monthlyMemberService'
import type { BacklogEvent, CalendarMember } from '../types/calendar'
import AvatarCropDialog from './AvatarCropDialog'
import { MemberAvatar } from './MemberIdentity'
import './MonthlyMember.css'

function useModal() {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  return dialog
}

function MonthlyMemberEditor({ month, current, imageUrl, members, onClose, onSaved }: {
  month: string
  current: MonthlyMemberSettings | null
  imageUrl: string | null
  members: CalendarMember[]
  onClose: () => void
  onSaved: (data: MonthlyMemberSettings) => void
}) {
  const id = useId()
  const dialog = useModal()
  const [memberId, setMemberId] = useState(current?.member_id ?? '')
  const [keepImage, setKeepImage] = useState(true)
  const [cropping, setCropping] = useState<File | null>(null)
  const [image, setImage] = useState<File | null>(null)
  const [preview, setPreview] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const shownImage = preview ?? (keepImage && memberId === current?.member_id ? imageUrl : null)

  useEffect(() => {
    if (preview) return () => URL.revokeObjectURL(preview)
  }, [preview])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      onSaved(await saveMonthlyMember(month, current, memberId, image, keepImage))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar el miembro del mes.')
      setBusy(false)
    }
  }

  return <>
    <dialog ref={dialog} className="agenda-modal agenda-quick-schedule" aria-labelledby={id}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }}>
      <header className="agenda-modal__header">
        <h2 id={id}>Editar Miembro de Emperium</h2>
        <button type="button" className="agenda-icon-button" aria-label="Cerrar" disabled={busy} onClick={onClose}><X size={18} /></button>
      </header>
      <form className="agenda-modal__form" onSubmit={(event) => void save(event)}>
        <div className="agenda-modal__field">
          <label htmlFor={id + '-member'}>Miembro del mes</label>
          <select id={id + '-member'} value={memberId} required disabled={busy} onChange={(event) => {
            setMemberId(event.target.value)
            setImage(null)
            setPreview(undefined)
          }}>
            <option value="">Elige un miembro</option>
            {members.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
          </select>
        </div>
        <label className="agenda-modal__field">Foto personalizada (opcional)
          <input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={busy || !memberId} onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) setCropping(file)
            event.target.value = ''
          }} />
        </label>
        {shownImage && <img className="calendar-countdown__preview" src={shownImage} alt="Vista previa de la foto" />}
        {(preview || (keepImage && memberId === current?.member_id && current?.image_path)) &&
          <button type="button" className="agenda-secondary-button" disabled={busy} onClick={() => {
            setKeepImage(false)
            setImage(null)
            setPreview(undefined)
          }}>Usar avatar del miembro</button>}
        {current?.used_at && <p>La elección de película de este mes ya se utilizó.</p>}
        {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
        <footer className="agenda-modal__actions">
          <button type="submit" className="agenda-primary-button" disabled={busy || !memberId}>{busy ? 'Guardando…' : 'Guardar miembro del mes'}</button>
        </footer>
      </form>
    </dialog>
    {cropping && <AvatarCropDialog wide file={cropping} onClose={() => setCropping(null)} onSave={async (file) => {
      setImage(file)
      setPreview(URL.createObjectURL(file))
      setCropping(null)
    }} />}
  </>
}

function MonthlyMoviePicker({ movies, today, onClose, onScheduled }: {
  movies: BacklogEvent[]
  today: string
  onClose: () => void
  onScheduled: (eventId: string, startsAt: string) => void
}) {
  const dialog = useModal()
  const id = useId()
  const [initial] = useState(() => isoToSantiagoDateAndTime(new Date(Date.now() + 30 * 60_000).toISOString()))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    const fields = new FormData(event.currentTarget)
    try {
      const movieId = String(fields.get('movie'))
      const start = santiagoDateTimeToIso(String(fields.get('date')), String(fields.get('time')))
      if (Date.parse(start) <= Date.now()) throw new Error('Elige una fecha y hora futuras.')
      await scheduleMonthlyMovie(movieId, start, Number(fields.get('duration')))
      onScheduled(movieId, start)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo programar la película.')
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="agenda-modal agenda-quick-schedule" aria-labelledby={id}
    onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }}>
    <header className="agenda-modal__header">
      <h2 id={id}><Star className="monthly-member-star" size={18} /> Elección del miembro del mes</h2>
      <button type="button" className="agenda-icon-button" aria-label="Cerrar" disabled={busy} onClick={onClose}><X size={18} /></button>
    </header>
    {movies.length ? <form className="agenda-modal__form" onSubmit={(event) => void save(event)}>
      <p>Puedes programar una película pendiente sin votación ni gacha. Al guardarla usas tu elección del mes.</p>
      <div className="agenda-modal__field">
        <label htmlFor={id + '-movie'}>Película</label>
        <select id={id + '-movie'} name="movie" defaultValue="" required disabled={busy}>
          <option value="">Elige una película</option>
          {movies.map((movie) => <option key={movie.id} value={movie.id}>{movie.title}</option>)}
        </select>
      </div>
      <label className="agenda-modal__field">Fecha
        <input name="date" type="date" min={today} defaultValue={initial.date} required disabled={busy} />
      </label>
      <div className="agenda-time-fields">
        <label className="agenda-modal__field">Hora (Santiago)
          <input name="time" type="time" defaultValue={initial.time} required disabled={busy} />
        </label>
        <label className="agenda-modal__field">Duración (minutos)
          <input name="duration" type="number" min="15" max="720" defaultValue="120" required disabled={busy} />
        </label>
      </div>
      {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
      <footer className="agenda-modal__actions">
        <button type="submit" className="agenda-gacha-button" disabled={busy}><Star size={16} /> Programar mi película</button>
      </footer>
    </form> : <p>No hay películas pendientes. Añade una sugerencia de película para poder elegirla.</p>}
  </dialog>
}

export default function MonthlyMember({ today, userId, isAdmin, members, movies, onScheduled, refreshKey }: {
  today: string
  userId: string
  isAdmin: boolean
  members: CalendarMember[]
  movies: BacklogEvent[]
  onScheduled: (eventId: string, startsAt: string) => void
  refreshKey: number
}) {
  const month = today.slice(0, 7) + '-01'
  const [settings, setSettings] = useState<MonthlyMemberSettings | null>()
  const [signed, setSigned] = useState<{ path: string; url: string }>()
  const [editor, setEditor] = useState<'member' | 'movie' | null>(null)
  const current = settings?.month_start === month ? settings : null
  const member = members.find((entry) => entry.id === current?.member_id)
  const path = current?.image_path
  const imageUrl = path && signed?.path === path ? signed.url : null

  useEffect(() => {
    let active = true
    function refresh() { void loadMonthlyMember(month).then((row) => { if (active) setSettings(row) }).catch(() => {}) }
    refresh()
    window.addEventListener('focus', refresh)
    return () => { active = false; window.removeEventListener('focus', refresh) }
  }, [month, refreshKey])

  useEffect(() => {
    if (!path) return
    let active = true
    function refresh(imagePath: string) {
      void loadMonthlyMemberImage(imagePath).then((url) => { if (active) setSigned({ path: imagePath, url }) }).catch(() => {})
    }
    refresh(path)
    const renewal = window.setInterval(() => refresh(path), 55 * 60_000)
    return () => { active = false; window.clearInterval(renewal) }
  }, [path])

  if (settings === undefined || (!member && !isAdmin)) return null

  return <div className="calendar-monthly-member">
    {member && <div className="calendar-monthly-member__display">
      <div className="calendar-monthly-member__photo">
        {imageUrl ? <img src={imageUrl} alt="" /> : <MemberAvatar member={member} />}
      </div>
      <div className="calendar-monthly-member__caption">
        <small>Miembro de Emperium</small>
        <strong>{member.display_name}</strong>
        {current?.movie_title && <small className="calendar-monthly-member__movie" title={current.movie_title}>
          <Star className="monthly-member-star" size={11} /> {current.movie_title}
        </small>}
      </div>
    </div>}
    {isAdmin && <button type="button"
      className={member ? 'agenda-icon-button' : 'agenda-secondary-button calendar-monthly-member__add'}
      aria-label={member ? 'Editar Miembro de Emperium' : 'Elegir Miembro de Emperium'} title="Editar Miembro de Emperium"
      onClick={() => setEditor('member')}>
      {member ? <Pencil size={16} /> : <><Star className="monthly-member-star" size={16} /> Miembro de Emperium</>}
    </button>}
    {member?.id === userId && !current?.used_at && <button type="button" className="agenda-gacha-button calendar-monthly-member__pick"
      onClick={() => setEditor('movie')} title="Elegir mi película"><Star size={15} /><span>Elegir mi película</span></button>}
    {isAdmin && editor === 'member' && <MonthlyMemberEditor month={month} current={current} imageUrl={imageUrl} members={members}
      onClose={() => setEditor(null)} onSaved={(saved) => {
        setSettings(saved)
        setEditor(null)
        void loadMonthlyMember(month).then(setSettings).catch(() => {})
      }} />}
    {member?.id === userId && editor === 'movie' && <MonthlyMoviePicker today={today} movies={movies}
      onClose={() => setEditor(null)} onScheduled={(id, start) => {
        setEditor(null)
        setSettings((previous) => previous ? {
          ...previous, used_at: new Date().toISOString(),
          movie_title: previous.movie_title ?? movies.find((movie) => movie.id === id)?.title,
        } : previous)
        onScheduled(id, start)
      }} />}
  </div>
}
