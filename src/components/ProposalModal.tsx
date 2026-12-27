/*
 * Modal para crear una nueva propuesta de actividad (sin fecha definitiva).
 * Comprime la portada seleccionada en el navegador antes de enviarla a Supabase.
 */

import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import {
  ImagePlus,
  Link2,
  Trash2,
  X,
} from 'lucide-react'

import { parseGenres } from '../lib/genres'
import CategoryIcon from './CategoryIcon'
import CatalogPicker from './CatalogPicker'
import type { CatalogItem } from '../../supabase/functions/_shared/catalog-types'
import {
  EVENT_CATEGORY_OPTIONS,
  categoryLabel,
  episodeLabel,
  hasEpisodes,
  MAX_EPISODE_NUMBER,
  PROPOSAL_DESCRIPTION_MAX_LENGTH,
  PROPOSAL_DESCRIPTION_MIN_LENGTH,
  PROPOSAL_TITLE_MAX_LENGTH,
  PROPOSAL_URL_MAX_LENGTH,
  validateExternalUrl,
} from '../lib/eventHelpers'
import {
  compressCoverImage,
  formatBytes,
  MAX_INPUT_IMAGE_BYTES,
  MAX_OUTPUT_COVER_BYTES,
  type ProcessedCoverImage,
} from '../lib/imageProcessing'
import {
  createProposal,
  editProposal,
  findDuplicateProposal,
  type CreatedProposalResult,
} from '../services/proposalService'
import type { BacklogEvent, CalendarMember, EventCategory } from '../types/calendar'

interface ProposalModalProps {
  open: boolean
  onClose: () => void
  onCreated: (created: CreatedProposalResult) => void
  editing?: BacklogEvent | null
  adminMembers?: CalendarMember[]
}

export default function ProposalModal({
  open,
  onClose,
  onCreated,
  editing,
  adminMembers,
}: ProposalModalProps) {
  const titleId = useId()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const previewUrlRef = useRef<string | null>(null)

  const [title, setTitle] = useState(editing?.title ?? '')
  const [description, setDescription] = useState(editing?.description ?? '')
  const [genres, setGenres] = useState((editing?.genres ?? editing?.catalog_metadata?.genres)?.join(', ') ?? '')
  const [category, setCategory] = useState<EventCategory>(editing?.category ?? 'movie')
  const [seasonNumber, setSeasonNumber] = useState(editing?.season_number?.toString() ?? '')
  const [episodeNumber, setEpisodeNumber] = useState(editing?.episode_number?.toString() ?? '')
  const [episodeTotal, setEpisodeTotal] = useState(editing?.episode_total?.toString() ?? '')
  const [monthlyMemberId, setMonthlyMemberId] = useState(editing?.monthly_feature_member_id ?? '')
  const [isMonthlyPick, setIsMonthlyPick] = useState(Boolean(editing?.monthly_feature_member_id))
  const [keepExistingCover, setKeepExistingCover] = useState(true)
  const episodesEnabled = hasEpisodes(category)
  const episodes = {
    season_number: episodesEnabled && seasonNumber ? Number(seasonNumber) : null,
    episode_number: episodesEnabled && episodeNumber ? Number(episodeNumber) : null,
    episode_total: episodesEnabled && episodeTotal ? Number(episodeTotal) : null,
  }
  const episode = episodeLabel(episodes)
  const [catalogItem, setCatalogItem] = useState<CatalogItem | null>(null)
  const [useCatalogImage, setUseCatalogImage] = useState(true)
  const [externalUrl, setExternalUrl] = useState(editing?.external_url ?? '')
  const [coverImage, setCoverImage] = useState<ProcessedCoverImage | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [processingImage, setProcessingImage] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [checkingDuplicate, setCheckingDuplicate] = useState(false)
  const [duplicate, setDuplicate] = useState<{ key: string; title: string; location: string } | null>(null)
  const duplicateKey = JSON.stringify([
    title.trim(), category, episodes.season_number, episodes.episode_number, catalogItem?.provider, catalogItem?.externalId,
  ])
  const duplicateWarning = duplicate?.key === duplicateKey ? duplicate : null
  const originalDescription = editing?.description?.trim() ?? ''
  const keepsOldDescription = Boolean(editing && description.trim() === originalDescription)
  const [errorMessage, setErrorMessage] = useState('')

  const clearPreviewUrl = () => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current)
      previewUrlRef.current = null
    }
    setPreviewUrl(null)
  }

  const resetForm = () => {
    clearPreviewUrl()
    setTitle('')
    setDescription('')
    setCategory('movie')
    setGenres('')
    setSeasonNumber('')
    setEpisodeNumber('')
    setEpisodeTotal('')
    setCatalogItem(null)
    setUseCatalogImage(true)
    setExternalUrl('')
    setCoverImage(null)
    setProcessingImage(false)
    setSubmitting(false)
    setDuplicate(null)
    setErrorMessage('')
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  // Libera Object URL al desmontar el modal.
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current)
        previewUrlRef.current = null
      }
    }
  }, [])

  // Cierra con tecla Escape cuando no hay una operación en curso.
  useEffect(() => {
    if (!open) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !submitting && !checkingDuplicate && !processingImage) {
        resetForm()
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, submitting, checkingDuplicate, processingImage, onClose])

  if (!open) return null

  const isBusy = checkingDuplicate || submitting || processingImage
  const catalogKind = category === 'movie' || category === 'game' || episodesEnabled ? category : null
  const catalogImage = useCatalogImage ? catalogItem?.imageUrl : undefined
  const displayImage = previewUrl ?? catalogImage ?? (keepExistingCover ? editing?.cover_url : undefined)

  function applyCatalogItem(item: CatalogItem) {
    setCatalogItem(item)
    setKeepExistingCover(false)
    setGenres(item.genres?.join(', ') ?? '')
    setUseCatalogImage(true)
    setTitle(item.title.slice(0, PROPOSAL_TITLE_MAX_LENGTH))
    if (item.description) setDescription(item.description.slice(0, PROPOSAL_DESCRIPTION_MAX_LENGTH))
    setExternalUrl(item.externalUrl)
  }

  function handleRequestClose() {
    if (isBusy) return
    resetForm()
    onClose()
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return

    setErrorMessage('')
    setProcessingImage(true)

    try {
      const processed = await compressCoverImage(file)
      const nextPreviewUrl = URL.createObjectURL(processed.blob)

      clearPreviewUrl()
      previewUrlRef.current = nextPreviewUrl
      setPreviewUrl(nextPreviewUrl)
      setCoverImage(processed)
    } catch (error) {
      clearPreviewUrl()
      setCoverImage(null)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo procesar la imagen seleccionada.',
      )
    } finally {
      setProcessingImage(false)
    }
  }

  function handleRemoveImage() {
    if (isBusy) return
    if (!previewUrl) {
      setUseCatalogImage(false)
      setKeepExistingCover(false)
    }
    clearPreviewUrl()
    setCoverImage(null)
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isBusy) return

    setErrorMessage('')

    const cleanTitle = title.trim()
    const cleanDescription = description.trim()

    if (cleanTitle.length < 1 || cleanTitle.length > PROPOSAL_TITLE_MAX_LENGTH) {
      setErrorMessage(
        `Ingresa un título de entre 1 y ${PROPOSAL_TITLE_MAX_LENGTH} caracteres.`,
      )
      return
    }

    if (
      (!keepsOldDescription && cleanDescription.length < PROPOSAL_DESCRIPTION_MIN_LENGTH) ||
      cleanDescription.length > PROPOSAL_DESCRIPTION_MAX_LENGTH
    ) {
      setErrorMessage(
        `Ingresa una descripción de entre ${PROPOSAL_DESCRIPTION_MIN_LENGTH} y ${PROPOSAL_DESCRIPTION_MAX_LENGTH} caracteres.`,
      )
      return
    }

    const urlValidation = validateExternalUrl(externalUrl)
    if (!urlValidation.valid) {
      setErrorMessage(urlValidation.error ?? 'El enlace externo no es válido.')
      return
    }

    if (!duplicateWarning) {
      setCheckingDuplicate(true)
      try {
        const match = await findDuplicateProposal({ title: cleanTitle, category, ...episodes, catalogItem }, editing?.id)
        if (match) {
          setDuplicate({ key: duplicateKey, ...match })
          return
        }
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : 'No se pudo comprobar si la actividad ya existe.')
        return
      } finally {
        setCheckingDuplicate(false)
      }
    }

    setSubmitting(true)
    try {
      const input = {
        title: cleanTitle,
        description: cleanDescription,
        category,
        genres: parseGenres(genres),
        ...episodes,
        externalUrl: urlValidation.normalized ?? '',
        coverImage,
        catalogItem,
        useCatalogImage,
      }
      const result = editing
        ? await editProposal(editing, input, keepExistingCover, adminMembers && category === 'movie' && isMonthlyPick ? monthlyMemberId : null)
        : await createProposal(input)

      resetForm()
      onCreated(result)
      onClose()
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar la propuesta. Intenta nuevamente.',
      )
      setSubmitting(false)
    }
  }

  return (
    <div
      className="agenda-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          handleRequestClose()
        }
      }}
    >
      <section
        className="agenda-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="agenda-modal__header">
          <div>
            <h2 id={titleId}>{editing ? 'Editar sugerencia' : 'Añadir sugerencia'}</h2>
            {!editing && <p>Tu propuesta aparecerá en la bandeja para que el grupo pueda programarla.</p>}
          </div>
          <button
            type="button"
            className="agenda-icon-button"
            onClick={handleRequestClose}
            disabled={isBusy}
            aria-label="Cerrar formulario"
          >
            <X size={18} />
          </button>
        </header>

        <form className="agenda-modal__form" onSubmit={handleSubmit}>
          <div className="agenda-modal__field">
            <span className="agenda-modal__label">Categoría *</span>
            <div
              className="agenda-category-grid"
              role="group"
              aria-label="Categoría de la actividad"
            >
              {EVENT_CATEGORY_OPTIONS.map((option) => {
                const isSelected = category === option.value
                return (
                  <button
                    key={option.value}
                    type="button"
                    className={`agenda-category-chip${isSelected ? ' is-selected' : ''}`}
                    onClick={() => {
                      if (category === option.value) return
                      setCategory(option.value)
                      setGenres('')
                      setCatalogItem(null)
                    }}
                    aria-pressed={isSelected}
                    disabled={isBusy}
                  >
                    <CategoryIcon category={option.value} size={14} />
                    <span>{option.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          {catalogKind && (
            <CatalogPicker key={catalogKind} kind={catalogKind} selection={catalogItem}
              disabled={isBusy} onSelect={applyCatalogItem} onClear={() => setCatalogItem(null)} />
          )}

          {editing && adminMembers && category === 'movie' && (
            <div className="agenda-modal__field">
              <label className="agenda-monthly-assignment-toggle">
                <input type="checkbox" checked={isMonthlyPick} disabled={isBusy}
                  onChange={(event) => setIsMonthlyPick(event.target.checked)} />
                Película del miembro del mes
              </label>
              {isMonthlyPick && <>
                <label htmlFor={titleId + '-member'}>Miembro de Emperium</label>
                <select id={titleId + '-member'} value={monthlyMemberId} required disabled={isBusy}
                  onChange={(event) => setMonthlyMemberId(event.target.value)}>
                  <option value="">Elige un miembro</option>
                  {adminMembers.map((member) => <option key={member.id} value={member.id}>{member.display_name}</option>)}
                </select>
              </>}
            </div>
          )}

          <label className="agenda-modal__field">
            Géneros (opcional, separados por comas)
            <input type="text" value={genres} onChange={(event) => setGenres(event.target.value)} disabled={isBusy} />
          </label>

          <div className="agenda-modal__field">
            <div className="agenda-modal__label-row">
              <label htmlFor="proposal-title">Título *</label>
              <span>
                {title.trim().length}/{PROPOSAL_TITLE_MAX_LENGTH}
              </span>
            </div>
            <input
              id="proposal-title"
              type="text"
              maxLength={PROPOSAL_TITLE_MAX_LENGTH}
              placeholder="Ej: Jugar Ravenswatch o ver una peli pendiente"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={isBusy}
              autoFocus
              required
            />
          </div>

          {episodesEnabled && (
            <div className="agenda-time-fields agenda-episode-fields">
              <div className="agenda-modal__field">
                <label htmlFor="proposal-season">Temporada (opcional)</label>
                <input id="proposal-season" type="number" min={1} max={MAX_EPISODE_NUMBER} step={1}
                  value={seasonNumber} onChange={(event) => setSeasonNumber(event.target.value)} disabled={isBusy} />
              </div>
              <div className="agenda-modal__field">
                <label htmlFor="proposal-episode">Capítulo (opcional)</label>
                <input id="proposal-episode" type="number" min={1} max={MAX_EPISODE_NUMBER} step={1}
                  value={episodeNumber} onChange={(event) => setEpisodeNumber(event.target.value)}
                  required={episodeTotal !== ''} disabled={isBusy} />
              </div>
              <div className="agenda-modal__field">
                <label htmlFor="proposal-episode-total">Total de capítulos (opcional)</label>
                <input id="proposal-episode-total" type="number" min={Number(episodeNumber) || 1}
                  max={MAX_EPISODE_NUMBER} step={1} value={episodeTotal}
                  onChange={(event) => setEpisodeTotal(event.target.value)} disabled={isBusy} />
              </div>
            </div>
          )}

          <div className="agenda-modal__field">
            <div className="agenda-modal__label-row">
              <label htmlFor="proposal-description">Descripción *</label>
              <span>
                {description.trim().length}/{PROPOSAL_DESCRIPTION_MAX_LENGTH}
              </span>
            </div>
            <textarea
              id="proposal-description"
              rows={3}
              maxLength={PROPOSAL_DESCRIPTION_MAX_LENGTH}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              disabled={isBusy}
              required={!keepsOldDescription}
            />
          </div>

          <div className="agenda-modal__field">
            <div className="agenda-modal__label-row">
              <label htmlFor="proposal-url">
                <Link2 size={13} /> Enlace de referencia (opcional)
              </label>
              <span>URL http/https</span>
            </div>
            <input
              id="proposal-url"
              type="url"
              maxLength={PROPOSAL_URL_MAX_LENGTH}
              placeholder="https://www.imdb.com/... o enlace del juego/local"
              value={externalUrl}
              onChange={(event) => setExternalUrl(event.target.value)}
              disabled={isBusy}
            />
          </div>

          <div className="agenda-modal__field">
            <div className="agenda-modal__label-row">
              <label htmlFor="proposal-cover">Portada (opcional)</label>
              <span>
                Máx. entrada {formatBytes(MAX_INPUT_IMAGE_BYTES)} · Se optimiza a WebP (&le;{' '}
                {formatBytes(MAX_OUTPUT_COVER_BYTES)})
              </span>
            </div>

            {!displayImage ? (
              <label className="agenda-cover-picker" htmlFor="proposal-cover">
                <ImagePlus size={20} />
                <div>
                  <strong>
                    {processingImage
                      ? 'Procesando y comprimiendo imagen...'
                      : 'Seleccionar imagen desde tu equipo'}
                  </strong>
                  <span>JPG, PNG, WebP, GIF o AVIF · Se redimensiona a máx. 1200×800</span>
                </div>
              </label>
            ) : (
              <div className="agenda-cover-preview">
                <img src={displayImage} alt="Vista previa de la portada" />
                <div className="agenda-cover-preview__meta">
                  <strong>{coverImage ? 'Portada lista para subir' : catalogImage ? 'Portada del catálogo' : 'Portada actual'}</strong>
                  {coverImage && (
                    <span>
                      {coverImage.extension.toUpperCase()} · {coverImage.width}×{coverImage.height} px
                      {' · '}
                      {formatBytes(coverImage.compressedBytes)} (antes{' '}
                      {formatBytes(coverImage.originalBytes)})
                    </span>
                  )}
                  <div className="agenda-cover-preview__actions">
                    <label
                      className="agenda-secondary-button agenda-secondary-button--compact"
                      htmlFor="proposal-cover"
                    >
                      Cambiar imagen
                    </label>
                    <button
                      type="button"
                      className="agenda-danger-button"
                      onClick={handleRemoveImage}
                      disabled={isBusy}
                    >
                      <Trash2 size={14} /> Quitar
                    </button>
                  </div>
                </div>
              </div>
            )}

            <input
              ref={fileInputRef}
              id="proposal-cover"
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
              className="agenda-sr-only"
              onChange={(event) => void handleFileChange(event)}
              disabled={isBusy}
            />
          </div>

          <article className="agenda-proposal-preview" aria-label="Vista previa de la tarjeta">
            {displayImage ? <img src={displayImage} alt="" /> : <div><CategoryIcon category={category} size={24} /></div>}
            <div>
              <small>Vista previa · {categoryLabel(category)}{episode && ' · ' + episode}</small>
              <strong>{title.trim() || 'Título de la actividad'}</strong>
              {description.trim() && <p>{description.trim()}</p>}
            </div>
          </article>

          {duplicateWarning && (
            <p className="agenda-inline-message agenda-inline-message--warning" role="alert">
              Ya existe una actividad similar «{duplicateWarning.title}» {duplicateWarning.location}.
              Puedes revisar la propuesta o enviarla de todos modos.
            </p>
          )}

          {errorMessage && (
            <p className="agenda-inline-message agenda-inline-message--error" role="alert">
              {errorMessage}
            </p>
          )}

          <footer className="agenda-modal__actions">
            <button
              type="button"
              className="agenda-secondary-button"
              onClick={handleRequestClose}
              disabled={isBusy}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="agenda-primary-button"
              disabled={isBusy}
            >
              {submitting
                ? coverImage
                  ? 'Subiendo portada y guardando...'
                  : 'Guardando sugerencia…'
                : processingImage
                  ? 'Comprimiendo imagen...'
                  : checkingDuplicate
                    ? 'Buscando coincidencias…'
                    : duplicateWarning ? 'Guardar de todos modos' : editing ? 'Guardar cambios' : 'Enviar sugerencia'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  )
}
