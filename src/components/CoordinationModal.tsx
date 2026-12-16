/*
 * Editor de coordinación y votación de fechas para actividades aprobadas sin fecha.
 * Permite configurar lugar y cierre (creador o admin), proponer alternativas
 * en event_date_options, votar disponibilidad en date_option_votes y cerrar
 * atómicamente mediante finalize_event_date_voting().
 */

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useState,
  type FormEvent,
} from 'react'
import {
  AlertTriangle,
  Bell,
  CalendarCheck2,
  CalendarPlus,
  Check,
  Clock3,
  ExternalLink,
  HelpCircle,
  History,
  MapPin,
  Save,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react'

import MemberIdentity, { MemberResponses } from './MemberIdentity'
import CategoryIcon from './CategoryIcon'
import {
  CALENDAR_TIME_ZONE,
  categoryLabel,
  episodeLabel,
  DATE_VOTE_LABEL,
  coordinationLabel,
  EVENT_LOCATION_MAX_LENGTH,
  formatSantiagoDateTime,
  formatSantiagoOptionRange,
  getSafeExternalHref,
  isoToSantiagoDateAndTime,
  santiagoDateTimeToIso,
} from '../lib/eventHelpers'
import {
  addEventDateOption,
  archiveExpiredDateOptions,
  deleteOpenDateOption,
  finalizeEventDateVoting,
  forceMovieSchedule,
  loadEventDateOptions,
  removeDateOptionVote,
  resendDateVoteNotice,
  updateCoordinationSettings,
  upsertDateOptionVote,
} from '../services/coordinationService'
import { removeProposal } from '../services/proposalService'
import type {
  AvailabilitySlot,
  BacklogEvent,
  CalendarMember,
  DateVoteResponse,
  EventDateOption,
} from '../types/calendar'

interface CoordinationModalProps {
  event: BacklogEvent
  focusOptionId?: string
  initialDate: string
  initialStartTime: string | null
  membersById: Map<string, CalendarMember>
  availability: AvailabilitySlot[]
  currentUserId: string
  isAdmin: boolean
  onClose: () => void
  onChanged: (feedbackMessage?: string) => Promise<void>
  onForcedDate: (startsAt: string) => void
}

const DURATION_OPTIONS = [
  { minutes: 60, label: '1 hora' },
  { minutes: 90, label: '1 h 30 min' },
  { minutes: 120, label: '2 horas' },
  { minutes: 150, label: '2 h 30 min' },
  { minutes: 180, label: '3 horas' },
  { minutes: 240, label: '4 horas' },
  { minutes: 300, label: '5 horas' },
]

const SLOT_TIME_FORMAT = new Intl.DateTimeFormat('es-CL', {
  timeZone: CALENDAR_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function santiagoDateKey(iso: string): string {
  return isoToSantiagoDateAndTime(iso).date
}

export default function CoordinationModal({
  event,
  focusOptionId,
  initialDate,
  initialStartTime,
  membersById,
  availability,
  currentUserId,
  isAdmin,
  onClose,
  onChanged,
  onForcedDate,
}: CoordinationModalProps) {
  const titleId = useId()

  const [options, setOptions] = useState<EventDateOption[]>([])
  const [loadingOptions, setLoadingOptions] = useState(false)
  const [savingSettings, setSavingSettings] = useState(false)
  const [addingOption, setAddingOption] = useState(false)
  const [votingOptionId, setVotingOptionId] = useState<string | null>(null)
  const [deletingOptionId, setDeletingOptionId] = useState<string | null>(null)
  const [finalizing, setFinalizing] = useState(false)
  const [removingProposal, setRemovingProposal] = useState(false)
  const [sendingNotice, setSendingNotice] = useState(false)
  const [forcingDate, setForcingDate] = useState(false)

  const initialClosingParts = event.voting_closes_at
    ? isoToSantiagoDateAndTime(event.voting_closes_at)
    : null

  const [locationInput, setLocationInput] = useState(event.location ?? '')
  const [closingDateInput, setClosingDateInput] = useState(
    initialClosingParts?.date ?? '',
  )
  const [closingTimeInput, setClosingTimeInput] = useState(
    initialClosingParts?.time || '23:59',
  )

  const [optionDate, setOptionDate] = useState(initialDate)
  const [optionStartTime, setOptionStartTime] = useState(initialStartTime ?? '19:00')
  const [durationMinutes, setDurationMinutes] = useState(120)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [archivingExpired, setArchivingExpired] = useState(false)

  const [errorMessage, setErrorMessage] = useState('')
  const [successMessage, setSuccessMessage] = useState('')
  const [imageError, setImageError] = useState(false)

  const fetchOptions = useCallback(async (eventId: string) => {
    setLoadingOptions(true)
    try {
      const list = await loadEventDateOptions(eventId)
      setOptions(list)
      setNowMs(Date.now())
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar las alternativas.',
      )
    } finally {
      setLoadingOptions(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    loadEventDateOptions(event.id)
      .then((list) => {
        if (!active) return
        setOptions(list)
        setNowMs(Date.now())
      })
      .catch((error) => {
        if (!active) return
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'No se pudieron cargar las alternativas.',
        )
      })
      .finally(() => {
        if (active) setLoadingOptions(false)
      })

    const intervalId = window.setInterval(() => {
      setNowMs(Date.now())
    }, 30_000)

    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [event.id])

  const isBusy = forcingDate || archivingExpired ||
    savingSettings ||
    addingOption ||
    votingOptionId !== null ||
    deletingOptionId !== null ||
    finalizing || removingProposal || sendingNotice

  useEffect(() => {
    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape' && !isBusy) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isBusy, onClose])

  const dayAvailabilityReference = useMemo(() => {
    if (!optionDate || optionDate < santiagoDateKey(new Date(nowMs).toISOString())) return []
    return availability
      .filter((slot) => santiagoDateKey(slot.starts_at) === optionDate)
      .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
  }, [availability, optionDate, nowMs])

  const openOptions = useMemo(
    () => options.filter((opt) => opt.status === 'open')
      .sort((first, second) => Number(second.id === focusOptionId) - Number(first.id === focusOptionId)),
    [options, focusOptionId],
  )

  const historyOptions = useMemo(
    () => options.filter((opt) => opt.status !== 'open'),
    [options],
  )

  const currentEvent = event
  const episode = episodeLabel(currentEvent)
  const canForceSchedule = isAdmin && currentEvent.category === 'movie'
  const creator = currentEvent.created_by ? membersById.get(currentEvent.created_by) : undefined
  const selectedOption = openOptions[0]
  const postedBy = selectedOption?.proposed_by ? membersById.get(selectedOption.proposed_by) : undefined
  const canConfigure = isAdmin || currentEvent.created_by === currentUserId
  const votingDeadlinePassed = Boolean(
    currentEvent.voting_closes_at &&
      new Date(currentEvent.voting_closes_at).getTime() <= nowMs,
  )
  const votingDeadlinePending = Boolean(
    currentEvent.voting_closes_at &&
      new Date(currentEvent.voting_closes_at).getTime() > nowMs,
  )

  const optionPreview = (() => {
    if (!optionDate || !optionStartTime) return null
    try {
      const startIso = santiagoDateTimeToIso(optionDate, optionStartTime)
      const endIso = new Date(
        new Date(startIso).getTime() + durationMinutes * 60 * 1000,
      ).toISOString()
      return {
        startIso,
        endIso,
        label: formatSantiagoOptionRange(startIso, endIso),
      }
    } catch {
      return null
    }
  })()

  const pastOption = optionPreview && Date.parse(optionPreview.startIso) <= nowMs
  const finishedOption = optionPreview && Date.parse(optionPreview.endIso) <= nowMs

  async function handleForceSchedule() {
    if (!canForceSchedule || isBusy || !optionPreview) return
    const { startIso, endIso, label } = optionPreview
    const prompt = (finishedOption ? '¿Registrar como vista el ' : '¿Fijar directamente el ') + label + '?'
    if (!window.confirm(prompt)) return

    setErrorMessage('')
    setSuccessMessage('')
    setForcingDate(true)
    try {
      const result = await forceMovieSchedule({
        eventId: currentEvent.id, startsAt: startIso, endsAt: endIso, location: locationInput,
      })
      await onChanged(result === 'completed' ? 'Película registrada como vista.' : 'Película programada.')
      onForcedDate(startIso)
      onClose()
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo fijar el horario.')
    } finally {
      setForcingDate(false)
    }
  }

  // Cuenta votos 'available' de miembros habilitados para replicar exactamente la RPC.
  const openOptionMetrics = openOptions.map((opt) => {
    const validVotes = opt.votes.filter((vote) => membersById.has(vote.user_id))
    const availableVotes = validVotes.filter((v) => v.response === 'available')
    const maybeVotes = validVotes.filter((v) => v.response === 'maybe')
    const unavailableVotes = validVotes.filter((v) => v.response === 'unavailable')
    const myVote =
      validVotes.find((v) => v.user_id === currentUserId)?.response ?? null

    return {
      option: opt,
      availableVotes,
      maybeVotes,
      unavailableVotes,
      myVote,
      availableCount: availableVotes.length,
    }
  })

  const maxAvailableVotes = openOptionMetrics.reduce(
    (max, item) => Math.max(max, item.availableCount),
    0,
  )
  const topMetrics = openOptionMetrics.filter((item) => item.availableCount === maxAvailableVotes)
  const topOptionIds = new Set(topMetrics.map((item) => item.option.id))
  const hasTie = topMetrics.length > 1
  const hasExpiredOptions = openOptions.some((option) => new Date(option.starts_at).getTime() <= nowMs)

  async function handleArchiveExpired() {
    if (isBusy || !canConfigure) return
    setArchivingExpired(true)
    setErrorMessage('')
    setSuccessMessage('')
    try {
      const count = await archiveExpiredDateOptions(currentEvent.id)
      await Promise.all([fetchOptions(currentEvent.id), onChanged()])
      setSuccessMessage(count ? 'Las alternativas vencidas se movieron al historial.' : 'No hay alternativas vencidas.')
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudieron archivar las alternativas.')
    } finally {
      setArchivingExpired(false)
    }
  }

  function buildClosingIsoFromInputs(): string | null {
    if (!closingDateInput.trim()) return null
    const time = closingTimeInput.trim() || '23:59'
    return santiagoDateTimeToIso(closingDateInput.trim(), time)
  }

  function hasUnsavedSettings(): boolean {
    const nextLocation = locationInput.trim()
    const currentLocation = (currentEvent.location ?? '').trim()
    if (nextLocation !== currentLocation) return true

    let nextClosingIso: string | null
    try {
      nextClosingIso = buildClosingIsoFromInputs()
    } catch {
      return true
    }
    const currentClosingMs = currentEvent.voting_closes_at
      ? new Date(currentEvent.voting_closes_at).getTime()
      : null
    const nextClosingMs = nextClosingIso
      ? new Date(nextClosingIso).getTime()
      : null

    return currentClosingMs !== nextClosingMs
  }

  async function persistSettings(): Promise<boolean> {
    if (locationInput.trim().length > EVENT_LOCATION_MAX_LENGTH) {
      setErrorMessage(
        `El lugar no puede superar los ${EVENT_LOCATION_MAX_LENGTH} caracteres.`,
      )
      return false
    }

    const closingIso = buildClosingIsoFromInputs()
    await updateCoordinationSettings({
      eventId: currentEvent.id,
      location: locationInput,
      votingClosesAt: closingIso,
    })
    return true
  }

  async function handleSaveSettings(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    if (isBusy || !canConfigure) return

    setErrorMessage('')
    setSuccessMessage('')
    setSavingSettings(true)
    try {
      const ok = await persistSettings()
      if (!ok) return
      await onChanged()
      setSuccessMessage('Configuración de coordinación guardada.')
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo guardar la configuración.',
      )
    } finally {
      setSavingSettings(false)
    }
  }

  async function handleAddDateOption(formEvent: FormEvent<HTMLFormElement>) {
    formEvent.preventDefault()
    if (isBusy) return

    setErrorMessage('')
    setSuccessMessage('')

    if (!optionPreview) {
      setErrorMessage('Selecciona una fecha, hora de inicio y duración válidas.')
      return
    }

    if (new Date(optionPreview.startIso).getTime() <= Date.now()) {
      setErrorMessage('El horario de inicio debe quedar en el futuro.')
      return
    }

    if (votingDeadlinePassed) {
      setErrorMessage(
        'La votación superó su fecha de cierre. Amplía o quita el cierre para agregar más alternativas.',
      )
      return
    }

    setAddingOption(true)
    try {
      if (canConfigure && hasUnsavedSettings()) {
        const ok = await persistSettings()
        if (!ok) {
          setAddingOption(false)
          return
        }
      }

      const { discordSent } = await addEventDateOption({
        eventId: currentEvent.id,
        startsAt: optionPreview.startIso,
        endsAt: optionPreview.endIso,
      })

      await Promise.all([fetchOptions(currentEvent.id), onChanged()])
      setSuccessMessage(`Alternativa «${optionPreview.label}» agregada a la votación.`)
      if (!discordSent) setErrorMessage('La fecha se guardó. Revisa el canal para confirmar el aviso de Discord.')
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo agregar la alternativa de fecha.',
      )
    } finally {
      setAddingOption(false)
    }
  }

  async function handleVote(
    optionId: string,
    currentVote: DateVoteResponse | null,
    nextVote: DateVoteResponse,
  ) {
    if (isBusy) return
    if (votingDeadlinePassed) {
      setErrorMessage('La votación ya cerró su plazo para nuevos votos.')
      return
    }

    setErrorMessage('')
    setSuccessMessage('')
    setVotingOptionId(optionId)

    try {
      if (currentVote === nextVote) {
        await removeDateOptionVote(optionId)
      } else {
        await upsertDateOptionVote({ optionId, response: nextVote })
      }
      await Promise.all([fetchOptions(currentEvent.id), onChanged()])
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'No se pudo registrar tu voto.',
      )
    } finally {
      setVotingOptionId(null)
    }
  }

  async function handleDeleteOption(optionId: string) {
    if (isBusy) return
    const confirmed = window.confirm(
      '¿Eliminar esta alternativa abierta y sus votos?',
    )
    if (!confirmed) return

    setErrorMessage('')
    setSuccessMessage('')
    setDeletingOptionId(optionId)

    try {
      await deleteOpenDateOption(optionId)
      await Promise.all([fetchOptions(currentEvent.id), onChanged()])
      setSuccessMessage('Alternativa eliminada.')
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo eliminar la alternativa.',
      )
    } finally {
      setDeletingOptionId(null)
    }
  }

  async function handleResendNotice(option: EventDateOption) {
    if (!isAdmin || isBusy || votingDeadlinePassed || Date.parse(option.starts_at) <= Date.now()) return
    const when = formatSantiagoOptionRange(option.starts_at, option.ends_at)
    const message = `¿Reenviar a @guild el aviso de «${currentEvent.title}» para ${when}?`
    if (!window.confirm(message)) return

    setSendingNotice(true)
    setErrorMessage('')
    setSuccessMessage('')
    try {
      await resendDateVoteNotice(option.id)
      setSuccessMessage('Aviso reenviado a @guild en Discord.')
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo reenviar el aviso.')
    } finally {
      setSendingNotice(false)
    }
  }

  async function handleRemoveProposal() {
    if (isBusy || !window.confirm('¿Eliminar «' + currentEvent.title + '» y retirar todas sus fechas del calendario para el grupo?')) return
    setRemovingProposal(true)
    setErrorMessage('')
    try {
      await removeProposal(currentEvent.id)
      onClose()
      await onChanged('Sugerencia eliminada del calendario y de la bandeja.')
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo eliminar la sugerencia.')
    } finally {
      setRemovingProposal(false)
    }
  }

  async function handleFinalizeVoting(selectedOptionId: string | null = null) {
    if (isBusy || !canConfigure || hasExpiredOptions) return

    setErrorMessage('')
    setSuccessMessage('')
    setFinalizing(true)

    try {
      await finalizeEventDateVoting({ eventId: currentEvent.id, selectedOptionId })
      await onChanged('Actividad «' + currentEvent.title + '» programada en el calendario.')
      onClose()
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo finalizar la votación.',
      )
    } finally {
      setFinalizing(false)
    }
  }

  const safeHref = getSafeExternalHref(currentEvent.external_url)
  const showCoverImage = Boolean(currentEvent.cover_url) && !imageError

  return (
    <div
      className="agenda-modal-backdrop"
      role="presentation"
      onClick={(clickEvent) => {
        if (clickEvent.target === clickEvent.currentTarget && !isBusy) {
          onClose()
        }
      }}
    >
      <section
        className="agenda-modal agenda-modal--wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="agenda-modal__header">
          <div className="agenda-coord-hero">
            {showCoverImage ? (
              <img
                className="agenda-coord-hero__cover"
                src={currentEvent.cover_url as string}
                alt={`Portada de ${currentEvent.title}`}
                onError={() => setImageError(true)}
              />
            ) : (
              <div
                className={`agenda-coord-hero__placeholder agenda-pending-card__cover--${currentEvent.category}`}
                aria-hidden="true"
              >
                <CategoryIcon category={currentEvent.category} size={24} />
              </div>
            )}
            <div>
              <p className="agenda-eyebrow">
                COORDINACIÓN · {categoryLabel(currentEvent.category).toUpperCase()}
              </p>
              <h2 id={titleId}>{currentEvent.title}</h2>
              {episode && <p className="agenda-episode-detail">{episode}</p>}
              <div className="agenda-coord-hero__meta">
                <span className="agenda-coord-pill">
                  {coordinationLabel(currentEvent.coordination_status)}
                </span>
                {currentEvent.location && (
                  <span className="agenda-coord-pill">
                    <MapPin size={11} /> {currentEvent.location}
                  </span>
                )}
                {safeHref && (
                  <a
                    href={safeHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="agenda-pending-card__link"
                  >
                    Enlace <ExternalLink size={11} />
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="agenda-coord-header-actions">
            {isAdmin && selectedOption && Date.parse(selectedOption.starts_at) > nowMs && !votingDeadlinePassed && (
              <button type="button" className="agenda-icon-button" disabled={isBusy}
                onClick={() => void handleResendNotice(selectedOption)}
                aria-label="Reenviar aviso a Discord" title="Reenviar aviso a @guild en Discord">
                <Bell size={17} />
              </button>
            )}
            <button type="button" className="agenda-icon-button agenda-remove-proposal"
              disabled={isBusy} onClick={() => void handleRemoveProposal()}
              aria-label="Eliminar sugerencia" title="Eliminar sugerencia">
              <Trash2 size={16} />
            </button>
            <button type="button" className="agenda-icon-button" onClick={onClose}
              disabled={isBusy} aria-label="Cerrar editor de coordinación">
              <X size={18} />
            </button>
          </div>
        </header>

        {currentEvent.description && (
          <p className="agenda-coord-description">{currentEvent.description}</p>
        )}
        {(creator || postedBy) && (
          <div className="agenda-event-creator">
            {creator && <MemberIdentity member={creator} status="Creó la propuesta" />}
            {postedBy && <MemberIdentity member={postedBy} status="Publicó esta fecha" />}
          </div>
        )}

        {errorMessage && (
          <p
            className="agenda-inline-message agenda-inline-message--error"
            role="alert"
          >
            {errorMessage}
          </p>
        )}
        {successMessage && (
          <p
            className="agenda-inline-message agenda-inline-message--success"
            role="status"
          >
            {successMessage}
          </p>
        )}

        <div className="agenda-coord-sections">
          {/* Configuración de lugar y cierre (solo creador o admin pueden editar). */}
          {canConfigure && (
            <form
              className="agenda-coord-box"
              onSubmit={(e) => void handleSaveSettings(e)}
            >
              <div className="agenda-coord-box__title">
                <MapPin size={15} />
                <strong>Detalles de coordinación</strong>
              </div>

              <div className="agenda-coord-settings-grid">
                <div className="agenda-modal__field">
                  <label htmlFor="coord-location">Lugar o plataforma</label>
                  <input
                    id="coord-location"
                    type="text"
                    maxLength={EVENT_LOCATION_MAX_LENGTH}
                    placeholder="Ej. Donde el Yonah / Discord / Cine"
                    value={locationInput}
                    onChange={(e) => setLocationInput(e.target.value)}
                    disabled={isBusy}
                  />
                </div>

                <div className="agenda-modal__field">
                  <label htmlFor="coord-close-date">
                    Cierre automático (opcional)
                  </label>
                  <div className="agenda-coord-closing-inputs">
                    <input
                      id="coord-close-date"
                      type="date"
                      value={closingDateInput}
                      onChange={(e) => setClosingDateInput(e.target.value)}
                      disabled={isBusy}
                    />
                    <input
                      aria-label="Hora de cierre"
                      type="time"
                      value={closingTimeInput}
                      onChange={(e) => setClosingTimeInput(e.target.value)}
                      disabled={isBusy || !closingDateInput}
                    />
                    {closingDateInput && (
                      <button
                        type="button"
                        className="agenda-secondary-button agenda-secondary-button--compact"
                        onClick={() => setClosingDateInput('')}
                        disabled={isBusy}
                      >
                        Sin límite
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="agenda-coord-box__footer">
                <span className="agenda-coord-hint">
                  Si defines cierre automático, la votación no podrá cerrarse antes de esa hora.
                </span>
                <button
                  type="submit"
                  className="agenda-secondary-button agenda-secondary-button--compact"
                  disabled={isBusy || !hasUnsavedSettings()}
                >
                  <Save size={13} />
                  {savingSettings ? 'Guardando...' : 'Guardar detalles'}
                </button>
              </div>
            </form>
          )}

          {/* Formulario para proponer una alternativa de fecha/horario. */}
          <form
            className="agenda-coord-box"
            onSubmit={(e) => void handleAddDateOption(e)}
          >
            <div className="agenda-coord-box__title">
              <CalendarPlus size={15} />
              <strong>Agregar alternativa de fecha</strong>
            </div>

            <div className="agenda-coord-option-grid">
              <div className="agenda-modal__field">
                <label htmlFor="coord-option-date">Fecha</label>
                <input
                  id="coord-option-date"
                  min={canForceSchedule ? undefined : santiagoDateKey(new Date(nowMs).toISOString())}
                  type="date"
                  value={optionDate}
                  onChange={(e) => setOptionDate(e.target.value)}
                  disabled={isBusy || (votingDeadlinePassed && !canForceSchedule)}
                  required
                />
              </div>

              <div className="agenda-modal__field">
                <label htmlFor="coord-option-time">Hora inicio (Santiago)</label>
                <input
                  id="coord-option-time"
                  type="time"
                  value={optionStartTime}
                  onChange={(e) => setOptionStartTime(e.target.value)}
                  disabled={isBusy || (votingDeadlinePassed && !canForceSchedule)}
                  required
                />
              </div>

              <div className="agenda-modal__field">
                <label htmlFor="coord-option-duration">Duración</label>
                <select
                  id="coord-option-duration"
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  disabled={isBusy || (votingDeadlinePassed && !canForceSchedule)}
                >
                  {DURATION_OPTIONS.map((item) => (
                    <option key={item.minutes} value={item.minutes}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {dayAvailabilityReference.length > 0 && (
              <div className="agenda-coord-reference">
                <span className="agenda-coord-reference__title">
                  <Users size={13} /> Disponibilidad registrada ese día (solo referencia):
                </span>
                <div className="agenda-coord-reference__chips">
                  {dayAvailabilityReference.map((slot) => {
                    const member = membersById.get(slot.user_id)
                    if (!member) return null
                    return (
                      <MemberIdentity key={slot.id} member={member} bar
                        status={SLOT_TIME_FORMAT.format(new Date(slot.starts_at)) + '–' + SLOT_TIME_FORMAT.format(new Date(slot.ends_at))} />
                    )
                  })}
                </div>
              </div>
            )}

            <div className="agenda-coord-box__footer">
              <span className="agenda-coord-hint">
                {optionPreview
                  ? `Propuesta: ${optionPreview.label}`
                  : 'Completa fecha y hora para ver el rango.'}
              </span>
              <button
                type="submit"
                className="agenda-primary-button agenda-primary-button--inline"
                disabled={isBusy || !optionPreview || votingDeadlinePassed || Boolean(pastOption)}
              >
                <CalendarPlus size={14} />
                {addingOption ? 'Agregando...' : 'Agregar alternativa'}
              </button>
              {canForceSchedule && (
                <button type="button" className="agenda-secondary-button"
                  disabled={isBusy || !optionPreview || Boolean(pastOption && !finishedOption)}
                  onClick={() => void handleForceSchedule()}>
                  <CalendarCheck2 size={14} />
                  {forcingDate ? 'Guardando…' : finishedOption ? 'Registrar como vista' : 'Fijar directamente'}
                </button>
              )}
            </div>
          </form>

          {/* Alternativas abiertas y votación. */}
          <div className="agenda-coord-box">
            <div className="agenda-coord-box__title">
              <Clock3 size={15} />
              <strong>Alternativas en votación ({openOptions.length})</strong>
              {currentEvent.voting_closes_at && (
                <span className="agenda-coord-deadline">
                  {votingDeadlinePassed ? 'Plazo vencido: ' : 'Cierra: '}
                  {formatSantiagoDateTime(currentEvent.voting_closes_at)}
                </span>
              )}
            </div>

            <p className="agenda-coord-hint">
              Votar disponibilidad sirve para elegir fecha; la asistencia definitiva se confirma una vez programada la actividad.
            </p>

            {loadingOptions ? (
              <p className="agenda-empty-small">Cargando alternativas...</p>
            ) : openOptionMetrics.length === 0 ? (
              <p className="agenda-empty-small">
                Todavía no hay fechas abiertas para votar. Agrega al menos una arriba para iniciar la votación.
              </p>
            ) : (
              <div className="agenda-options-list">
                {openOptionMetrics.map(
                  ({
                    option,
                    maybeVotes,
                    unavailableVotes,
                    myVote,
                    availableCount,
                  }) => {
                    const isLeading = topOptionIds.has(option.id)
                    const isTopTied = hasTie && isLeading
                    const optionExpired = new Date(option.starts_at).getTime() <= nowMs
                    const canDeleteOption =
                      option.proposed_by === currentUserId || isAdmin
                    const isVotingThis = votingOptionId === option.id
                    const isDeletingThis = deletingOptionId === option.id

                    return (
                      <article
                        key={option.id}
                        className={`agenda-option-card${isTopTied ? ' is-tied' : isLeading ? ' is-leading' : ''}`}
                      >
                        <div className="agenda-option-card__top">
                          <div>
                            <strong>
                              {formatSantiagoOptionRange(
                                option.starts_at,
                                option.ends_at,
                              )}
                            </strong>
                            <div className="agenda-option-card__counts">
                              {optionExpired && <span className="agenda-tie-badge">Horario vencido</span>}
                              {isLeading && !isTopTied && availableCount > 0 && <span className="agenda-tie-badge">Más votos</span>}
                              <span className="agenda-vote-stat">
                                {availableCount} de {membersById.size} disponibles
                              </span>
                              {maybeVotes.length > 0 && (
                                <span className="agenda-vote-stat">
                                  {maybeVotes.length} quizás
                                </span>
                              )}
                              {unavailableVotes.length > 0 && (
                                <span className="agenda-vote-stat">
                                  {unavailableVotes.length} no puede
                                </span>
                              )}
                              {isTopTied && (
                                <span className="agenda-tie-badge">
                                  <AlertTriangle size={11} /> Empate
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="agenda-option-card__top-actions">
                            {isTopTied && canConfigure && (
                              <button
                                type="button"
                                className="agenda-primary-button agenda-primary-button--compact"
                                onClick={() => void handleFinalizeVoting(option.id)}
                                disabled={isBusy || votingDeadlinePending || hasExpiredOptions}
                              >
                                <CalendarCheck2 size={13} />
                                Elegir esta fecha
                              </button>
                            )}
                            {canDeleteOption && (
                              <button
                                type="button"
                                className="agenda-icon-button"
                                title="Eliminar alternativa abierta"
                                aria-label="Eliminar alternativa abierta"
                                onClick={() => void handleDeleteOption(option.id)}
                                disabled={isBusy}
                              >
                                <Trash2
                                  size={14}
                                  className={isDeletingThis ? 'is-spinning' : ''}
                                />
                              </button>
                            )}
                          </div>
                        </div>

                        <MemberResponses members={membersById} answers={new Map(option.votes.map((vote) => [
                          vote.user_id, DATE_VOTE_LABEL[vote.response],
                        ]))} />

                        <div
                          className="agenda-vote-buttons"
                          role="group"
                          aria-label="Votar disponibilidad para esta fecha"
                        >
                          <button
                            type="button"
                            className={`agenda-vote-btn is-available${myVote === 'available' ? ' is-active' : ''}`}
                            onClick={() =>
                              void handleVote(option.id, myVote, 'available')
                            }
                            disabled={
                              isBusy || isVotingThis || votingDeadlinePassed || optionExpired
                            }
                            aria-pressed={myVote === 'available'}
                          >
                            <Check size={13} /> Disponible
                          </button>
                          <button
                            type="button"
                            className={`agenda-vote-btn is-maybe${myVote === 'maybe' ? ' is-active' : ''}`}
                            onClick={() =>
                              void handleVote(option.id, myVote, 'maybe')
                            }
                            disabled={
                              isBusy || isVotingThis || votingDeadlinePassed || optionExpired
                            }
                            aria-pressed={myVote === 'maybe'}
                          >
                            <HelpCircle size={13} /> Quizás
                          </button>
                          <button
                            type="button"
                            className={`agenda-vote-btn is-unavailable${myVote === 'unavailable' ? ' is-active' : ''}`}
                            onClick={() =>
                              void handleVote(option.id, myVote, 'unavailable')
                            }
                            disabled={
                              isBusy || isVotingThis || votingDeadlinePassed || optionExpired
                            }
                            aria-pressed={myVote === 'unavailable'}
                          >
                            <XCircle size={13} /> No disponible
                          </button>
                        </div>
                      </article>
                    )
                  },
                )}
              </div>
            )}

            {/* Cierre de votación (creador o administrador). */}
            {canConfigure && hasExpiredOptions && (
              <div className="agenda-finalize-bar">
                <span>Archiva las fechas vencidas antes de cerrar la votación. Sus votos seguirán en el historial.</span>
                <button type="button" className="agenda-secondary-button" disabled={isBusy}
                  onClick={() => void handleArchiveExpired()}>
                  {archivingExpired ? 'Archivando…' : 'Archivar vencidas'}
                </button>
              </div>
            )}
            {canConfigure && !hasExpiredOptions && openOptionMetrics.length > 0 && (
              <div className="agenda-finalize-bar">
                <div className="agenda-finalize-bar__info">
                  {votingDeadlinePending ? (
                    <span>
                      El cierre está fijado para el{' '}
                      <strong>
                        {formatSantiagoDateTime(
                          currentEvent.voting_closes_at as string,
                        )}
                      </strong>
                      . Para cerrar antes, quita o ajusta la fecha de cierre arriba.
                    </span>
                  ) : hasTie ? (
                    <span>
                      <strong>Empate detectado:</strong> {topMetrics.length}{' '}
                      alternativas empatan con {maxAvailableVotes} votos
                      disponibles. Selecciona «Elegir esta fecha» en una de ellas.
                    </span>
                  ) : (
                    <span>
                      <strong>Ganadora actual:</strong>{' '}
                      {formatSantiagoOptionRange(
                        topMetrics[0].option.starts_at,
                        topMetrics[0].option.ends_at,
                      )}{' '}
                      ({maxAvailableVotes} disponibles).
                    </span>
                  )}
                </div>

                {!hasTie && (
                  <button
                    type="button"
                    className="agenda-primary-button agenda-primary-button--inline"
                    onClick={() => void handleFinalizeVoting(null)}
                    disabled={isBusy || votingDeadlinePending || hasExpiredOptions}
                  >
                    <CalendarCheck2 size={15} />
                    {finalizing ? 'Cerrando votación...' : 'Cerrar votación y fijar fecha'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Historial de rondas anteriores (conservado sin borrar opciones/votos). */}
          {historyOptions.length > 0 && (
            <details className="agenda-coord-history">
              <summary>
                <History size={14} /> Historial de alternativas anteriores (
                {historyOptions.length})
              </summary>
              <div className="agenda-coord-history__list">
                {historyOptions.map((opt) => {
                  const avail = opt.votes.filter(
                    (v) => v.response === 'available',
                  ).length
                  const maybe = opt.votes.filter(
                    (v) => v.response === 'maybe',
                  ).length
                  const unavail = opt.votes.filter(
                    (v) => v.response === 'unavailable',
                  ).length
                  return (
                    <div key={opt.id} className="agenda-coord-history__item">
                      <strong>
                        {formatSantiagoOptionRange(opt.starts_at, opt.ends_at)}
                      </strong>
                      <span>
                        {opt.status === 'selected' ? 'Ganadora' : 'Cerrada'} ·{' '}
                        {avail} disponibles · {maybe} quizás · {unavail} no
                        pueden
                      </span>
                      <MemberResponses members={membersById} answers={new Map(opt.votes.map((vote) => [
                        vote.user_id, DATE_VOTE_LABEL[vote.response],
                      ]))} />
                    </div>
                  )
                })}
              </div>
            </details>
          )}
        </div>
      </section>
    </div>
  )
}
