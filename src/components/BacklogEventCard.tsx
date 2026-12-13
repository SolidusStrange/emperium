/*
 * Tarjeta horizontal de una propuesta aprobada sin fecha definitiva.
 * Soporta drag and drop hacia el calendario (FullCalendar Draggable mediante
 * data-event-id) y botón táctil «Programar» para elegir fecha y hora.
 */

import { useState } from 'react'
import { CalendarPlus, ExternalLink, GripVertical, Trash2 } from 'lucide-react'

import MemberIdentity from './MemberIdentity'
import CategoryIcon from './CategoryIcon'
import {
  categoryLabel,
  coordinationLabel,
  getSafeExternalHref,
  formatSantiagoDateTime,
} from '../lib/eventHelpers'
import type { BacklogEvent, CalendarMember, ScheduledEvent } from '../types/calendar'

interface BacklogEventCardProps {
  event: BacklogEvent | ScheduledEvent
  creator?: CalendarMember
  currentUserId: string
  onAction: () => void
  onRemove?: () => void
  removing?: boolean
}

export default function BacklogEventCard({
  event,
  creator,
  currentUserId,
  onAction,
  onRemove,
  removing = false,
}: BacklogEventCardProps) {
  const [imageError, setImageError] = useState(false)
  const showCoverImage = Boolean(event.cover_url) && !imageError
  const safeHref = getSafeExternalHref(event.external_url)
  const isCreator = event.created_by === currentUserId
  const pending = 'open_options_count' in event ? event : null
  const watched = 'starts_at' in event ? event : null

  return (
    <article
      className={watched ? 'agenda-pending-card is-watched' : 'agenda-pending-card'}
      data-event-id={pending?.id}
      data-event-title={event.title}
      data-coordination-status={event.coordination_status}
    >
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

      <div className="agenda-pending-card__content">
        <div className="agenda-pending-card__badges">
          <span className="agenda-pending-card__category">
            {categoryLabel(event.category)}
          </span>
          <div className="agenda-pending-card__badges-right">
            {isCreator && (
              <span className="agenda-pending-card__role-badge">Tu propuesta</span>
            )}
            {pending && <span
              className="agenda-pending-card__drag-hint"
              title="Arrastra esta tarjeta sobre un día del calendario"
              aria-hidden="true"
            >
              <GripVertical size={13} />
            </span>}
          </div>
        </div>

        <strong title={event.title}>{event.title}</strong>

        {event.description && (
          <p className="agenda-pending-card__description" title={event.description}>
            {event.description}
          </p>
        )}

        {creator && <MemberIdentity member={creator} />}

        {watched && <div className="agenda-pending-card__meta-row">
          <span className="agenda-watched-label">Vista</span>
          <small>{formatSantiagoDateTime(watched.starts_at)}</small>
        </div>}
        {pending && <div className="agenda-pending-card__meta-row">
          <span
            className={`agenda-pending-card__status is-${event.coordination_status}`}
          >
            {coordinationLabel(event.coordination_status)}
          </span>
          <small>
            Quorum {event.quorum}
            {pending.open_options_count > 0 &&
              ` · ${pending.open_options_count} ${pending.open_options_count === 1 ? 'fecha' : 'fechas'}`}
            {pending.unique_voters_count > 0 &&
              ` · ${pending.unique_voters_count} ${pending.unique_voters_count === 1 ? 'voto' : 'votos'}`}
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

          {pending && onRemove && (
            <button type="button" className="agenda-icon-button agenda-remove-proposal"
              disabled={removing} onClick={onRemove} onMouseDown={(event) => event.stopPropagation()}
              onTouchStart={(event) => event.stopPropagation()} aria-label={'Eliminar sugerencia ' + event.title}>
              <Trash2 size={14} />
            </button>
          )}

          {safeHref && (
            <a
              href={safeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="agenda-pending-card__link"
              title="Abrir enlace externo de referencia"
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
            >
              Enlace <ExternalLink size={11} />
            </a>
          )}
        </div>
      </div>
    </article>
  )
}
