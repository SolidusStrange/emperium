import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { ExternalLink, X } from 'lucide-react'
import type { CatalogItem } from '../../supabase/functions/_shared/catalog-types'
import { isCatalogImage } from '../../supabase/functions/_shared/catalog-types'
import { getSafeExternalHref, hasEpisodes, validateExternalUrl } from '../lib/eventHelpers'
import {
  createRecommendation, deleteRecommendation, updateRecommendation,
  type Recommendation,
} from '../services/recommendationService'
import { RECOMMENDATION_CATEGORY_OPTIONS, type RecommendationCategory } from '../lib/recommendationCategories'
import { decodeHtmlEntities } from '../lib/decodeHtmlEntities'
import { parseGenres } from '../lib/genres'
import { parseRating } from '../services/ratingService'
import CatalogPicker from './CatalogPicker'

export default function RecommendationForm({ item, onClose, onSaved, onDeleted }: {
  onClose: () => void
  item?: Recommendation
  onSaved: (item: Recommendation) => void
  onDeleted: (id: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [category, setCategory] = useState<RecommendationCategory>(item?.category ?? 'movie')
  const [title, setTitle] = useState(item?.title ?? '')
  const [description, setDescription] = useState(() =>
    item?.category === 'game' ? decodeHtmlEntities(item.description) : item?.description ?? '',
  )
  const [genres, setGenres] = useState(item?.genres?.join(', ') ?? '')
  const [reason, setReason] = useState(item?.reason ?? '')
  const [rating, setRating] = useState(item?.author_rating?.toLocaleString('es-CL') ?? '')
  const [url, setUrl] = useState(item?.external_url ?? '')
  const [catalog, setCatalog] = useState<CatalogItem | null>(null)
  const [originalCover, setOriginalCover] = useState(item?.cover_url ?? null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const kind = category === 'movie' || category === 'game' || category === 'manga' || hasEpisodes(category) ? category : null

  useEffect(() => { dialog.current?.showModal() }, [])

  function selectItem(item: CatalogItem) {
    setCatalog(item)
    setGenres(item.genres?.join(', ') ?? '')
    setOriginalCover(null)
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
      const input = {
        category, title: title.trim(), description: description.trim(), reason: reason.trim(),
        genres: parseGenres(genres),
        author_rating: rating.trim() ? parseRating(rating) : null,
        external_url: link.normalized,
        cover_url: catalog && isCatalogImage(catalog.provider, catalog.imageUrl) ? catalog.imageUrl : originalCover,
      }
      onSaved(item ? await updateRecommendation(item.id, input) : await createRecommendation(input))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo publicar la recomendación.')
      setSaving(false)
    }
  }

  async function remove() {
    if (!item || saving || !window.confirm('¿Borrar esta recomendación y todos sus votos?')) return
    setError('')
    setSaving(true)
    try {
      await deleteRecommendation(item.id)
      onDeleted(item.id)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'No se pudo eliminar la recomendación.')
      setSaving(false)
    }
  }

  return (
    <dialog ref={dialog} className="agenda-modal agenda-quick-schedule" aria-labelledby={id}
      onCancel={(event) => { event.preventDefault(); if (!saving) onClose() }}>
      <header className="agenda-modal__header">
        <h2 id={id}>{item ? 'Editar recomendación' : 'Añadir recomendación'}</h2>
        <button type="button" className="agenda-icon-button" onClick={onClose} disabled={saving} aria-label="Cerrar">
          <X size={19} />
        </button>
      </header>
      <form className="agenda-modal__form" onSubmit={(event) => void submit(event)}>
        <label className="agenda-modal__field">
          Categoría
          <select value={category} disabled={saving} onChange={(event) => {
            setCategory(event.target.value as RecommendationCategory)
            setOriginalCover(null)
            setGenres('')
            setCatalog(null)
          }}>
            {RECOMMENDATION_CATEGORY_OPTIONS.filter(({ value }) => value !== 'other' || item?.category === 'other')
              .map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {kind && <CatalogPicker key={kind} kind={kind} disabled={saving} selection={catalog}
          onSelect={selectItem} onClear={() => setCatalog(null)} />}
        <label className="agenda-modal__field">
          Géneros (opcional, separados por comas)
          <input type="text" value={genres} disabled={saving} onChange={(event) => setGenres(event.target.value)} />
        </label>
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
          Tu valoración del 1 al 10 (opcional)
          <input type="text" inputMode="decimal" placeholder="Ej. 9,5" disabled={saving}
            value={rating} onChange={(event) => setRating(event.target.value)} />
        </label>
        <label className="agenda-modal__field">
          <span><ExternalLink size={13} /> Enlace de referencia (opcional)</span>
          <input type="url" maxLength={500} disabled={saving} value={url}
            onChange={(event) => setUrl(event.target.value)} />
        </label>
        {error && <p role="alert" className="agenda-inline-message agenda-inline-message--error">{error}</p>}
        <footer className="agenda-modal__actions recommendation-form__actions">
          {item && <button type="button" className="agenda-secondary-button recommendation-vote is-dislike"
            onClick={() => void remove()} disabled={saving}>Borrar recomendación</button>}
          <button type="button" className="agenda-secondary-button" onClick={onClose} disabled={saving}>Cancelar</button>
          <button type="submit" className="agenda-primary-button" disabled={saving}>
            {saving ? 'Guardando…' : item ? 'Guardar cambios' : 'Publicar recomendación'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
