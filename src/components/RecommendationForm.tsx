import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ExternalLink, X } from 'lucide-react'
import type { CatalogItem } from '../../supabase/functions/_shared/catalog-types'
import { isCatalogImage } from '../../supabase/functions/_shared/catalog-types'
import { EVENT_CATEGORY_OPTIONS, getSafeExternalHref, hasEpisodes, validateExternalUrl } from '../lib/eventHelpers'
import { createRecommendation, type Recommendation } from '../services/recommendationService'
import type { EventCategory } from '../types/calendar'
import CatalogPicker from './CatalogPicker'

export default function RecommendationForm({ onClose, onCreated }: {
  onClose: () => void
  onCreated: (item: Recommendation) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [category, setCategory] = useState<EventCategory>('movie')
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [reason, setReason] = useState('')
  const [url, setUrl] = useState('')
  const [catalog, setCatalog] = useState<CatalogItem | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const kind = category === 'movie' || category === 'game' || hasEpisodes(category) ? category : null

  useEffect(() => { dialog.current?.showModal() }, [])

  function selectItem(item: CatalogItem) {
    setCatalog(item)
    setTitle(item.title.slice(0, 150))
    if (item.description) setDescription(item.description.slice(0, 1000))
    setUrl(getSafeExternalHref(item.externalUrl) ?? '')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    setError('')
    const link = validateExternalUrl(url)
    if (!link.valid) {
      setError(link.error ?? 'Revisa el enlace.')
      return
    }
    if (!title.trim() || !description.trim() || !reason.trim()) {
      setError('Completa el título, la descripción y el motivo de la recomendación.')
      return
    }

    setSaving(true)
    try {
      onCreated(await createRecommendation({
        category, title: title.trim(), description: description.trim(), reason: reason.trim(),
        external_url: link.normalized,
        cover_url: catalog && isCatalogImage(catalog.provider, catalog.imageUrl) ? catalog.imageUrl : null,
      }))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo publicar la recomendación.')
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className="agenda-modal agenda-quick-schedule" aria-labelledby={id}
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose() }}>
      <header className="agenda-modal__header">
        <h2 id={id}>Añadir recomendación</h2>
        <button type="button" className="agenda-icon-button" onClick={onClose} disabled={saving} aria-label="Cerrar">
          <X size={19} />
        </button>
      </header>
      <form className="agenda-modal__form" onSubmit={(event) => void submit(event)}>
        <label className="agenda-modal__field">
          Categoría
          <select value={category} disabled={saving} onChange={(event) => {
            setCategory(event.target.value as EventCategory)
            setCatalog(null)
          }}>
            {EVENT_CATEGORY_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {kind && <CatalogPicker key={kind} kind={kind} disabled={saving} selection={catalog}
          onSelect={selectItem} onClear={() => setCatalog(null)} />}
        <label className="agenda-modal__field">
          Título
          <input type="text" maxLength={150} required disabled={saving} value={title}
            onChange={(event) => setTitle(event.target.value)} />
        </label>
        <label className="agenda-modal__field">
          Descripción
          <textarea maxLength={1000} rows={3} required disabled={saving} value={description}
            onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label className="agenda-modal__field">
          ¿Por qué lo recomiendas?
          <textarea maxLength={1000} rows={3} required disabled={saving} value={reason}
            onChange={(event) => setReason(event.target.value)} />
        </label>
        <label className="agenda-modal__field">
          <span><ExternalLink size={13} /> Enlace de referencia (opcional)</span>
          <input type="url" maxLength={500} disabled={saving} value={url}
            onChange={(event) => setUrl(event.target.value)} />
        </label>
        {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
        <footer className="agenda-modal__actions">
          <button type="button" className="agenda-secondary-button" onClick={onClose} disabled={saving}>Cancelar</button>
          <button type="submit" className="agenda-primary-button" disabled={saving}>
            {saving ? 'Publicando…' : 'Publicar recomendación'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
