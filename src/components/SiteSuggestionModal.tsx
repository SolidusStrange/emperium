import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Check, X } from 'lucide-react'
import {
  completeSiteSuggestion,
  createSiteSuggestion,
  loadSiteSuggestions,
  SITE_SUGGESTION_MAX_LENGTH,
  type SiteSuggestion,
} from '../services/siteSuggestionService'
import type { CalendarMember } from '../types/calendar'

export default function SiteSuggestionModal({ membersById, isAdmin, onClose }: {
  membersById: ReadonlyMap<string, CalendarMember>
  isAdmin: boolean
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [suggestions, setSuggestions] = useState<SiteSuggestion[]>([])
  const [body, setBody] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    dialog.current?.showModal()
    let active = true
    void loadSiteSuggestions().then((items) => {
      if (active) setSuggestions(items)
    }).catch((failure: Error) => {
      if (active) setError(failure.message)
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || loading || !body.trim()) return
    setBusy(true)
    setError('')
    try {
      const suggestion = await createSiteSuggestion(body)
      setSuggestions((items) => [suggestion, ...items])
      setBody('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo enviar la sugerencia.')
    } finally {
      setBusy(false)
    }
  }

  async function complete(suggestion: SiteSuggestion) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await completeSiteSuggestion(suggestion.id)
      setSuggestions((items) => [
        ...items.filter((item) => item.id !== suggestion.id),
        { ...suggestion, completed: true },
      ])
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo marcar como lista.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} className="agenda-modal agenda-site-suggestions" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose() }}>
      <header className="agenda-modal__header">
        <h2 id={titleId}>Buzón de sugerencias</h2>
        <button type="button" className="agenda-icon-button" aria-label="Cerrar buzón"
          onClick={onClose} disabled={busy}><X size={18} /></button>
      </header>
      <form className="agenda-modal__form" onSubmit={(event) => void submit(event)}>
        <div className="agenda-modal__field">
          <label htmlFor={titleId + '-body'}>¿Qué podríamos añadir a Emperium?</label>
          <textarea id={titleId + '-body'} value={body} onChange={(event) => setBody(event.target.value)}
            maxLength={SITE_SUGGESTION_MAX_LENGTH} rows={3} required />
        </div>
        <footer className="agenda-modal__actions">
          <button type="submit" className="agenda-primary-button" disabled={busy || loading || !body.trim()}>
            Enviar sugerencia
          </button>
        </footer>
      </form>
      {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
      <section className="agenda-site-suggestions__board" aria-label="Sugerencias del grupo" aria-busy={loading}>
        {loading && <p role="status" className="agenda-empty-small">Cargando sugerencias…</p>}
        {!loading && suggestions.length === 0 && !error &&
          <p className="agenda-empty-small">Aún no hay sugerencias.</p>}
        {suggestions.length > 0 && (
          <ul className="agenda-site-suggestions__list">
            {suggestions.map((suggestion) => (
              <li key={suggestion.id} className={suggestion.completed ? 'is-completed' : undefined}>
                <div>
                  <p>{suggestion.body}</p>
                  <small>{(suggestion.created_by && membersById.get(suggestion.created_by)?.display_name) || 'Miembro'}</small>
                </div>
                {suggestion.completed ? <span className="agenda-site-suggestions__completed"><Check size={14} /> Lista</span>
                  : isAdmin && (
                    <button type="button" className="agenda-secondary-button" disabled={busy}
                      onClick={() => void complete(suggestion)}><Check size={14} /> Marcar lista</button>
                  )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </dialog>
  )
}
