/*
 * Modal de detalle de evento ya programado en el calendario.
 * Permite confirmar o actualizar la asistencia definitiva en event_responses
 * (separada de availability_slots y de date_option_votes) y consultar el historial.
 */

import { useCallback, useEffect, useId, useState } from 'react'
import {
  CalendarCheck2,
  Check,
  ExternalLink,
  HelpCircle,
  History,
  MapPin,
  Send,
  Users,
  X,
  XCircle,
} from 'lucide-react'

import MemberIdentity, { MemberResponses } from './MemberIdentity'
import { invokeMemberFunction } from '../services/edgeService'
import CategoryIcon from './CategoryIcon'
import {
  categoryLabel,
  episodeLabel,
  ATTENDANCE_LABEL,
  DATE_VOTE_LABEL,
  formatSantiagoOptionRange,
  getSafeExternalHref,
} from '../lib/eventHelpers'
import {
  loadEventDateOptions,
  loadEventResponses,
  removeEventResponse,
  setMovieWatched,
  upsertEventResponse,
} from '../services/coordinationService'
import type {
  CalendarMember,
  EventAttendanceResponse,
  EventDateOption,
  EventResponseItem,
  ScheduledEvent,
} from '../types/calendar'

interface ScheduledEventModalProps {
  event: ScheduledEvent
  completed: boolean
  membersById: Map<string, CalendarMember>
  currentUserId: string
  isAdmin: boolean
  onPublished: () => Promise<void>
  onClose: () => void
}

export default function ScheduledEventModal({
  event,
  completed,
  membersById,
  currentUserId,
  isAdmin,
  onPublished,
  onClose,
}: ScheduledEventModalProps) {
  const titleId = useId()

  const [responses, setResponses] = useState<EventResponseItem[]>([])
  const [dateHistory, setDateHistory] = useState<EventDateOption[]>([])
  const [loading, setLoading] = useState(true)
  const [savingResponse, setSavingResponse] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [discordResult, setDiscordResult] = useState<{ message: string; error?: boolean }>()
  const [publishedMessageId, setPublishedMessageId] = useState<string>()
  const [changingWatched, setChangingWatched] = useState(false)
  const [openedAt] = useState(() => Date.now())
  const busy = savingResponse || publishing || changingWatched
  const [errorMessage, setErrorMessage] = useState('')
  const [imageError, setImageError] = useState(false)

  const loadDetails = useCallback(async (eventId: string) => {
    setLoading(true)
    setErrorMessage('')
    try {
      const [respList, historyList] = await Promise.all([
        loadEventResponses(eventId),
        loadEventDateOptions(eventId),
      ])
      setResponses(respList)
      setDateHistory(historyList)
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo cargar el detalle del evento.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([
      loadEventResponses(event.id),
      loadEventDateOptions(event.id),
    ])
      .then(([respList, historyList]) => {
        if (!active) return
        setResponses(respList)
        setDateHistory(historyList)
      })
      .catch((error) => {
        if (!active) return
        setErrorMessage(
          error instanceof Error
            ? error.message
            : 'No se pudo cargar el detalle del evento.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [event.id])

  useEffect(() => {
    const handleKeyDown = (keyEvent: KeyboardEvent) => {
      if (keyEvent.key === 'Escape' && !busy) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [busy, onClose])

  const currentEvent = event
  const episode = episodeLabel(currentEvent)
  const creator = currentEvent.created_by ? membersById.get(currentEvent.created_by) : undefined
  const selectedOption = dateHistory.find((option) => option.status === 'selected')
  const postedById = selectedOption?.proposed_by ?? currentEvent.scheduled_by
  const postedBy = postedById ? membersById.get(postedById) : undefined
  const watched = currentEvent.status === 'completed'
  const canChangeWatched = isAdmin && currentEvent.category === 'movie'
    && (watched || Date.parse(currentEvent.ends_at) <= openedAt)
  const canPublish = !watched && currentEvent.coordination_status === 'finalized' && (isAdmin || currentEvent.created_by === currentUserId)
  const hasDiscordMessage = Boolean(currentEvent.discord_message_id || publishedMessageId)

  async function toggleWatched() {
    if (!canChangeWatched || busy) return
    setChangingWatched(true)
    setErrorMessage('')
    try {
      await setMovieWatched(currentEvent.id, !watched)
      await onPublished()
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'No se pudo cambiar el estado.')
    } finally {
      setChangingWatched(false)
    }
  }

  async function publish() {
    if (busy) return
    setPublishing(true)
    setDiscordResult(undefined)
    try {
      const result = await invokeMemberFunction<{ messageId: string; updated: boolean }>('publish-discord', { eventId: currentEvent.id })
      setPublishedMessageId(result.messageId)
      setDiscordResult({ message: result.updated ? 'Mensaje de Discord actualizado.' : 'Actividad publicada en Discord.' })
      await onPublished()
    } catch (error) {
      setDiscordResult({ message: error instanceof Error ? error.message : 'No se pudo publicar en Discord.', error: true })
    } finally {
      setPublishing(false)
    }
  }
  const validResponses = responses.filter((item) => membersById.has(item.user_id))
  const myResponse =
    validResponses.find((item) => item.user_id === currentUserId)?.response ??
    null
  const yesList = validResponses.filter((item) => item.response === 'yes')
  const maybeList = validResponses.filter((item) => item.response === 'maybe')
  const noList = validResponses.filter((item) => item.response === 'no')
  const safeHref = getSafeExternalHref(currentEvent.external_url)
  const showCoverImage = Boolean(currentEvent.cover_url) && !imageError

  async function handleSelectResponse(next: EventAttendanceResponse) {
    if (busy || watched) return
    setSavingResponse(true)
    setErrorMessage('')
    try {
      if (myResponse === next) {
        await removeEventResponse(currentEvent.id)
      } else {
        await upsertEventResponse({ eventId: currentEvent.id, response: next })
      }
      await loadDetails(currentEvent.id)
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'No se pudo actualizar tu asistencia.',
      )
    } finally {
      setSavingResponse(false)
    }
  }

  return (
    <div
      className="agenda-modal-backdrop"
      role="presentation"
      onClick={(clickEvent) => {
        if (clickEvent.target === clickEvent.currentTarget && !busy) {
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
                className={"agenda-coord-hero__cover" + (completed ? " is-watched" : "")}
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
                {completed ? 'ACTIVIDAD REALIZADA' : 'EVENTO PROGRAMADO · ' + categoryLabel(currentEvent.category).toUpperCase()}
              </p>
              <h2 id={titleId}>{currentEvent.title}</h2>
              {episode && <p className="agenda-episode-detail">{episode}</p>}
              <div className="agenda-coord-hero__meta">
                {currentEvent.monthly_member_pick && <span className="agenda-coord-pill monthly-member-label">
                  <span className="monthly-member-star" aria-hidden="true">★</span> Elección del miembro del mes
                </span>}
                <span className="agenda-coord-pill is-confirmed">
                  <CalendarCheck2 size={11} />{' '}
                  {formatSantiagoOptionRange(
                    currentEvent.starts_at,
                    currentEvent.ends_at,
                  )}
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

          <button
            type="button"
            className="agenda-icon-button"
            onClick={() => !busy && onClose()}
            disabled={busy}
            aria-label="Cerrar detalle del evento"
          >
            <X size={18} />
          </button>
        </header>

        {currentEvent.description && (
          <p className="agenda-coord-description">{currentEvent.description}</p>
        )}

        {(creator || postedBy) && (
          <div className="agenda-event-creator">
            {creator && <MemberIdentity member={creator} status="Creó la propuesta" />}
            {postedBy && <MemberIdentity member={postedBy}
              status={selectedOption?.proposed_by ? 'Publicó esta fecha' : 'Programó la actividad'} />}
          </div>
        )}
        {canChangeWatched && (
          <div className="agenda-discord-actions">
            <button type="button" className="agenda-secondary-button" disabled={busy} onClick={() => void toggleWatched()}>
              {changingWatched ? 'Guardando…' : watched ? 'Quitar marca de vista' : 'Marcar como vista'}
            </button>
          </div>
        )}
        {canPublish && (
          <div className="agenda-discord-actions">
            <button className="agenda-secondary-button" type="button" disabled={busy} onClick={() => void publish()}>
              <Send size={14} /> {publishing ? 'Enviando…' : hasDiscordMessage ? 'Actualizar en Discord' : 'Publicar en Discord'}
            </button>
            {discordResult && <p className={discordResult.error ? 'agenda-inline-message--error' : 'agenda-inline-message--success'}
              role={discordResult.error ? 'alert' : 'status'}>{discordResult.message}</p>}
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

        <div className="agenda-coord-sections">
          <div className="agenda-coord-box">
            <div className="agenda-coord-box__title">
              <Users size={15} />
              <strong>Asistencia</strong>
              {!loading && <span className="agenda-coord-hint" aria-live="polite">
                {yesList.length} de {membersById.size} confirmaron
              </span>}
            </div>

            {completed ? <p className="agenda-coord-hint">Historial de asistencia.</p> : <>
            <p className="agenda-coord-hint">
              Tu respuesta aquí confirma asistencia al evento programado y es independiente de tu disponibilidad horaria o votación previa.
            </p>

            <div
              className="agenda-vote-buttons"
              role="group"
              aria-label="Confirmar asistencia"
            >
              <button
                type="button"
                className={`agenda-vote-btn is-available${myResponse === 'yes' ? ' is-active' : ''}`}
                onClick={() => void handleSelectResponse('yes')}
                disabled={busy || loading}
                aria-pressed={myResponse === 'yes'}
              >
                <Check size={13} /> Sí ({yesList.length})
              </button>
              <button
                type="button"
                className={`agenda-vote-btn is-maybe${myResponse === 'maybe' ? ' is-active' : ''}`}
                onClick={() => void handleSelectResponse('maybe')}
                disabled={busy || loading}
                aria-pressed={myResponse === 'maybe'}
              >
                <HelpCircle size={13} /> Quizás ({maybeList.length})
              </button>
              <button
                type="button"
                className={`agenda-vote-btn is-unavailable${myResponse === 'no' ? ' is-active' : ''}`}
                onClick={() => void handleSelectResponse('no')}
                disabled={busy || loading}
                aria-pressed={myResponse === 'no'}
              >
                <XCircle size={13} /> No ({noList.length})
              </button>
            </div>
            </>}

            {loading ? (
              <p className="agenda-empty-small">Cargando respuestas...</p>
            ) : (
              <MemberResponses members={membersById} answers={new Map(validResponses.map((item) => [
                item.user_id, ATTENDANCE_LABEL[item.response],
              ]))} />
            )}
          </div>

          {dateHistory.length > 0 && (
            <details className="agenda-coord-history">
              <summary>
                <History size={14} /> Historial de votación ({dateHistory.length}{' '}
                alternativas)
              </summary>
              <div className="agenda-coord-history__list">
                {dateHistory.map((opt) => {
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
                        {opt.status === 'selected' ? 'Elegida' : 'Cerrada'} ·{' '}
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
