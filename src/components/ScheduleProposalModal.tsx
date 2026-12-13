import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { CalendarCheck2, X } from 'lucide-react'
import { EVENT_LOCATION_MAX_LENGTH, santiagoDateTimeToIso } from '../lib/eventHelpers'
import { scheduleProposal } from '../services/proposalService'
import type { BacklogEvent } from '../types/calendar'

export default function ScheduleProposalModal({
  event, initialDate, initialTime, today, isAdmin, onClose, onScheduled, onVote,
}: {
  event: BacklogEvent
  initialDate: string | null
  initialTime: string | null
  today: string
  isAdmin: boolean
  onClose: () => void
  onScheduled: (startsAt: string, status: 'approved' | 'completed') => void
  onVote: (date: string, time: string) => void
}) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [pickedDate, setPickedDate] = useState('')
  const [time, setTime] = useState(initialTime ?? '19:00')
  const [duration, setDuration] = useState('120')
  const [location, setLocation] = useState(event.location ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const date = initialDate ?? pickedDate
  const canRecordPast = isAdmin && event.category === 'movie'

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  async function submit(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    if (saving) return
    setError('')
    const minutes = Number(duration)
    if (!date || !time || !Number.isInteger(minutes) || minutes < 15 || minutes > 720) {
      setError('Completa la fecha, la hora y una duración de entre 15 y 720 minutos.')
      return
    }
    setSaving(true)
    try {
      const startsAt = santiagoDateTimeToIso(date, time)
      const endsAt = new Date(Date.parse(startsAt) + minutes * 60_000).toISOString()
      const status = await scheduleProposal(event.id, startsAt, endsAt, location.trim())
      onScheduled(startsAt, status)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo programar la sugerencia.')
      setSaving(false)
    }
  }

  return (
    <dialog className="agenda-modal agenda-quick-schedule" aria-labelledby={titleId} ref={dialog}
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose() }}>
      <header className="agenda-modal__header">
        <div><h2 id={titleId}>Programar actividad</h2><p>{event.title}</p></div>
        <button type="button" className="agenda-icon-button" aria-label="Cerrar" disabled={saving} onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <form className="agenda-modal__form" onSubmit={(event) => void submit(event)}>
        <div className="agenda-modal__field">
          <label htmlFor={titleId + '-date'}>Fecha</label>
          <input id={titleId + '-date'} type="date" value={date} readOnly={initialDate !== null}
            min={canRecordPast || initialDate !== null ? undefined : today}
            required disabled={saving} onChange={(event) => setPickedDate(event.target.value)} />
        </div>
        <div className="agenda-time-fields">
          <div className="agenda-modal__field">
            <label htmlFor={titleId + '-time'}>Hora (Santiago)</label>
            <input id={titleId + '-time'} type="time" value={time} required
              disabled={saving} onChange={(event) => setTime(event.target.value)} />
          </div>
          <div className="agenda-modal__field">
            <label htmlFor={titleId + '-duration'}>Duración (minutos)</label>
            <input id={titleId + '-duration'} type="number" min="15" max="720" value={duration} required
              disabled={saving} onChange={(event) => setDuration(event.target.value)} />
          </div>
        </div>
        <div className="agenda-modal__field">
          <label htmlFor={titleId + '-location'}>Lugar (opcional)</label>
          <input id={titleId + '-location'} type="text" value={location} maxLength={EVENT_LOCATION_MAX_LENGTH}
            disabled={saving} onChange={(event) => setLocation(event.target.value)} />
        </div>
        {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
        <footer className="agenda-modal__actions">
          <button type="button" className="agenda-secondary-button" disabled={saving} onClick={() => onVote(date, time)}>
            Coordinar por votación
          </button>
          <button type="submit" className="agenda-primary-button" disabled={saving}>
            <CalendarCheck2 size={16} /> {saving ? 'Guardando…' : 'Guardar en calendario'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
