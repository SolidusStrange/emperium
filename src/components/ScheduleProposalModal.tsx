import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { CalendarCheck2, X } from 'lucide-react'
import { EVENT_LOCATION_MAX_LENGTH, isoToSantiagoDateAndTime, santiagoDateTimeToIso } from '../lib/eventHelpers'
import { addEventDateOption } from '../services/coordinationService'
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
  onVote: (startsAt: string, discordSent: boolean) => void
}) {
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [pickedDate, setPickedDate] = useState('')
  const [suggestedTime] = useState(() =>
    initialTime ?? isoToSantiagoDateAndTime(new Date(Date.now() + 30 * 60_000).toISOString()).time,
  )
  const [time, setTime] = useState(suggestedTime)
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
      const startTimeMs = Date.parse(startsAt)
      if (initialTime === null && time === suggestedTime && date === today && startTimeMs <= Date.now()) {
        throw new Error('La hora sugerida ya pasó para hoy. Elige una hora posterior o una fecha futura.')
      }
      const endsAt = new Date(startTimeMs + minutes * 60_000).toISOString()
      const submitter = (formEvent.nativeEvent as SubmitEvent).submitter
      if (submitter?.getAttribute('value') === 'schedule') {
        const status = await scheduleProposal(event.id, startsAt, endsAt, location.trim())
        onScheduled(startsAt, status)
      } else {
        const { discordSent } = await addEventDateOption({ eventId: event.id, startsAt, endsAt })
        onVote(startsAt, discordSent)
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar la fecha de la sugerencia.')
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
          <label htmlFor={titleId + '-location'}>Lugar para programación directa (opcional)</label>
          <input id={titleId + '-location'} type="text" value={location} maxLength={EVENT_LOCATION_MAX_LENGTH}
            disabled={saving} onChange={(event) => setLocation(event.target.value)} />
        </div>
        {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
        <footer className="agenda-modal__actions">
          <button type="submit" value="vote" className="agenda-primary-button" disabled={saving}>
            <CalendarCheck2 size={16} /> {saving ? 'Guardando…' : 'Abrir votación'}
          </button>
          <button type="submit" value="schedule" className="agenda-secondary-button" disabled={saving}>
            Fijar directamente
          </button>
        </footer>
      </form>
    </dialog>
  )
}
