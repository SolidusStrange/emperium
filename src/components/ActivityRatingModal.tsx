import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { RATING_COMMENT_MAX_LENGTH, saveActivityRating } from '../services/ratingService'
import type { CompletedActivity } from '../types/calendar'

export default function ActivityRatingModal({ activity, userId, onClose, onSaved }: {
  activity: CompletedActivity
  userId: string
  onClose: () => void
  onSaved: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const savedRating = activity.ratings.find((item) => item.user_id === userId)
  const [rating, setRating] = useState(savedRating?.rating.toLocaleString('es-CL') ?? '')
  const [comment, setComment] = useState(savedRating?.comment ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => { dialog.current?.showModal() }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setError('')
    setSaving(true)
    try {
      await saveActivityRating(activity.id, userId, rating, comment)
      onSaved()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo guardar la valoración.')
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className="agenda-modal agenda-quick-schedule" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose() }}>
      <header className="agenda-modal__header">
        <div><h2 id={titleId}>Valorar actividad</h2><p>{activity.title}</p></div>
      </header>
      <form onSubmit={(event) => void submit(event)} className="agenda-modal__form">
        <div className="agenda-modal__field">
          <label htmlFor={titleId + '-rating'}>Tu nota del 1 al 10</label>
          <input id={titleId + '-rating'} type="text" inputMode="decimal" value={rating}
            onChange={(event) => setRating(event.target.value)} placeholder="Ej. 7,2"
            required disabled={saving} />
        </div>
        <div className="agenda-modal__field">
          <label htmlFor={titleId + '-comment'}>Comentario (opcional)</label>
          <textarea id={titleId + '-comment'} value={comment} onChange={(event) => setComment(event.target.value)}
            maxLength={RATING_COMMENT_MAX_LENGTH} rows={3} disabled={saving} />
        </div>
        {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
        <footer className="agenda-modal__actions">
          <button type="button" className="agenda-secondary-button" disabled={saving} onClick={onClose}>Cancelar</button>
          <button type="submit" className="agenda-primary-button" disabled={saving}>
            {saving ? 'Guardando…' : 'Guardar valoración'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
