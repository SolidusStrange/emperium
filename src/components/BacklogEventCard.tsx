/*
 * Tarjeta horizontal de una propuesta aprobada sin fecha definitiva.
 * Soporta drag and drop hacia el calendario (FullCalendar Draggable mediante
 * data-event-id) y botón táctil «Programar» para elegir fecha y hora.
 */

import { useState } from 'react'
import { CalendarPlus, ExternalLink, GripVertical, MessageSquare, Pencil, Star, Trash2 } from 'lucide-react'

import MemberIdentity, { MemberAvatar } from './MemberIdentity'
import CategoryIcon from './CategoryIcon'
import RatingCommentModal from './RatingCommentModal'
import {
  categoryLabel,
  coordinationLabel,
  episodeLabel,
  getSafeExternalHref,
  formatSantiagoDateTime,
} from '../lib/eventHelpers'
import type { BacklogEvent, CalendarMember, CompletedActivity } from '../types/calendar'

interface BacklogEventCardProps {
  event: BacklogEvent | CompletedActivity
  creator?: CalendarMember
  currentUserId: string
  onAction: () => void
  onRemove?: () => void
  onEdit?: () => void
  onMove?: (offset: -1 | 1) => void
  featuredMemberName?: string
  onRate?: () => void
  membersById?: ReadonlyMap<string, CalendarMember>
  removing?: boolean
}

export default function BacklogEventCard({
  event,
  creator,
  currentUserId,
  onAction,
  onRemove,
  onEdit,
  onMove,
  featuredMemberName,
  onRate,
  membersById,
  removing = false,
}: BacklogEventCardProps) {
  const [imageError, setImageError] = useState(false)
  const [openCommentUserId, setOpenCommentUserId] = useState<string | null>(null)
  const showCoverImage = Boolean(event.cover_url) && !imageError
  const safeHref = getSafeExternalHref(event.external_url)
  const isCreator = event.created_by === currentUserId
  const episode = episodeLabel(event)
  const pending = 'open_options_count' in event ? event : null
  const watched = 'ratings' in event ? event : null
  const ratings = watched?.ratings ?? []
  const openComment = ratings.find((item) => item.user_id === openCommentUserId)?.comment
  const average = ratings.length
    ? (ratings.reduce((sum, item) => sum + item.rating, 0) / ratings.length).toLocaleString('es-CL', {
        minimumFractionDigits: 1, maximumFractionDigits: 1,
      })
    : null

  return (
    <article
      className={watched ? 'agenda-pending-card is-watched' : 'agenda-pending-card'}
      data-event-id={pending?.id}
      data-event-title={event.title}
      data-coordination-status={event.coordination_status}
    >
      <div className={'agenda-pending-card__cover-frame' + (pending ? ' agenda-pending-card__calendar-drag' : '')}
        data-event-id={pending?.id} data-event-title={event.title}
        title={pending ? 'Arrastra la portada a un día del calendario' : undefined}>
      {showCoverImage ? (
        <div className="agenda-pending-card__cover-media">
          <img
            src={event.cover_url as string}
            alt={`Portada de ${event.title}`}
            loading="lazy"
            draggable={false}
            onError={() => setImageError(true)}
          />
        </div>
      ) : (
        <div
          className={`agenda-pending-card__cover agenda-pending-card__cover--${event.category}`}
          aria-hidden="true"
        >
          <CategoryIcon category={event.category} size={24} />
        </div>
      )}
      {(event.monthly_feature_member_id || watched?.monthly_member_pick) &&
        <span className="agenda-pending-card__star-ribbon" role="img" aria-label="Película del miembro del mes">
          <Star size={13} fill="currentColor" />
        </span>}
      </div>

      <div className="agenda-pending-card__content">
        <div className="agenda-pending-card__badges">
          <span className="agenda-pending-card__category">
            {categoryLabel(event.category)}{episode && ' · ' + episode}
          </span>
          <div className="agenda-pending-card__badges-right">
            {isCreator && (
              <span className="agenda-pending-card__role-badge">Tu propuesta</span>
            )}
            {pending && <button type="button"
              className="agenda-pending-card__drag-hint"
              title="Arrastra para reordenar o usa las flechas izquierda y derecha"
              aria-label={'Reordenar ' + event.title}
              onKeyDown={(key) => {
                if (key.key !== 'ArrowLeft' && key.key !== 'ArrowRight') return
                key.preventDefault()
                onMove?.(key.key === 'ArrowLeft' ? -1 : 1)
              }}
            >
              <GripVertical size={13} />
            </button>}
          </div>
        </div>

        <strong title={event.title}>{event.title}</strong>
        {featuredMemberName ? <span className="monthly-member-label">Elección de {featuredMemberName}</span>
          : watched?.monthly_member_pick && <span className="monthly-member-label">Elección del miembro del mes</span>}

        {event.description && (
          <p className="agenda-pending-card__description" title={event.description}>
            {event.description}
          </p>
        )}

        {creator && <MemberIdentity member={creator} />}

        {watched && <div className="agenda-pending-card__meta-row">
          <span className="agenda-watched-label">Realizada</span>
          <small>{formatSantiagoDateTime(watched.starts_at)}</small>
        </div>}
        {pending && <div className="agenda-pending-card__meta-row">
          <span
            className={`agenda-pending-card__status is-${event.coordination_status}`}
          >
            {coordinationLabel(event.coordination_status)}
          </span>
          <small>
            {pending.open_options_count > 0 &&
              pending.open_options_count + (pending.open_options_count === 1 ? ' fecha' : ' fechas')}
            {pending.unique_voters_count > 0 &&
              ' · ' + pending.unique_voters_count + (pending.unique_voters_count === 1 ? ' votante' : ' votantes')}
          </small>
        </div>}

        <div className="agenda-pending-card__footer">
          <button
            type="button"
            className="agenda-pending-card__program-btn"
            onMouseDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
            onClick={onAction}
            disabled={removing}
          >
            <CalendarPlus size={12} />
            {watched ? 'Ver detalle' : 'Programar'}
          </button>

          {watched && onRate && (
            <button type="button" className="agenda-pending-card__program-btn" onClick={onRate}>
              <Star size={13} /> {ratings.some((item) => item.user_id === currentUserId) ? 'Cambiar nota' : 'Valorar'}
            </button>
          )}

          {pending && onRemove && (
            <button type="button" className="agenda-icon-button agenda-remove-proposal"
              disabled={removing} onClick={onRemove} onMouseDown={(event) => event.stopPropagation()}
              onTouchStart={(event) => event.stopPropagation()} aria-label={'Eliminar sugerencia ' + event.title}>
              <Trash2 size={14} />
            </button>
          )}

          {pending && onEdit && <button type="button" className="agenda-icon-button"
            aria-label={'Editar ' + event.title} title="Editar sugerencia" disabled={removing} onClick={onEdit}>
            <Pencil size={14} />
          </button>}

          {safeHref && (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="agenda-pending-card__link"
              aria-label="Abrir enlace externo de referencia"
              title="Abrir enlace externo de referencia"
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
      {watched && (
        <aside className="agenda-activity-ratings" aria-label="Valoraciones">
          {ratings.length > 0 ? (
            <>
              <ul className="agenda-activity-ratings__list">
                {ratings.map(({ user_id, rating, comment }) => {
                  const member = membersById?.get(user_id)
                  const label = member?.display_name ?? 'Miembro'
                  const score = rating.toLocaleString('es-CL')
                  return (
                    <li key={user_id}>
                      <span role="img" aria-label={label} title={label}>
                        <MemberAvatar member={member ?? { display_name: label, avatar_url: null, color: null }} size="small" />
                      </span>
                      {comment && (
                        <button type="button" className="agenda-icon-button agenda-rating-comment-button"
                          aria-label={'Ver comentario de ' + label} onClick={() => setOpenCommentUserId(user_id)}>
                          <MessageSquare size={14} />
                        </button>
                      )}
                      <strong>{score}</strong>
                    </li>
                  )
                })}
              </ul>
              <span className="agenda-activity-ratings__average">Promedio <strong>{average}/10</strong></span>
            </>
          ) : <span className="agenda-empty-small">Sin valoraciones</span>}
        </aside>
      )}
      {openComment && openCommentUserId && (
        <RatingCommentModal author={membersById?.get(openCommentUserId)?.display_name ?? 'Miembro'}
          comment={openComment} onClose={() => setOpenCommentUserId(null)} />
      )}
    </article>
  )
}
