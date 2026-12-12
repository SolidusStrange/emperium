/*
 * Sección de moderación de propuestas pendientes dentro del panel administrativo.
 * Consulta eventos con status='pending_approval' y aplica aprobación/rechazo
 * mediante RLS y triggers de Supabase (is_admin() + events_set_approval_metadata).
 */

import { useState } from 'react'
import {
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  XCircle,
} from 'lucide-react'

import CategoryIcon from './CategoryIcon'
import {
  categoryLabel,
  getSafeExternalHref,
  REJECTION_REASON_MAX_LENGTH,
} from '../lib/eventHelpers'
import { moderateProposal } from '../services/proposalService'
import MemberIdentity from './MemberIdentity'
import type { PendingProposal } from '../types/calendar'

interface PendingProposalsSectionProps {
  proposals: PendingProposal[]
  loading: boolean
  error: string
  onModerated: () => Promise<void>
}

const CREATED_AT_FORMAT = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function formatCreatedAt(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return CREATED_AT_FORMAT.format(date)
}

export default function PendingProposalsSection({
  proposals,
  loading,
  error,
  onModerated,
}: PendingProposalsSectionProps) {
  const [actingProposalId, setActingProposalId] = useState<string | null>(null)
  const [rejectingProposalId, setRejectingProposalId] = useState<string | null>(null)
  const [rejectionReason, setRejectionReason] = useState('')
  const [actionError, setActionError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({})

  async function handleApprove(proposal: PendingProposal) {
    if (actingProposalId !== null) return

    setActingProposalId(proposal.id)
    setRejectingProposalId(null)
    setRejectionReason('')
    setActionError('')
    setActionSuccess('')

    try {
      await moderateProposal({
        eventId: proposal.id,
        decision: 'approved',
      })
      setActionSuccess(
        `Propuesta «${proposal.title}» aprobada. Ya aparece en la bandeja inferior del calendario.`,
      )
      await onModerated()
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No se pudo aprobar la propuesta.',
      )
    } finally {
      setActingProposalId(null)
    }
  }

  async function handleConfirmReject(proposal: PendingProposal) {
    if (actingProposalId !== null) return

    setActingProposalId(proposal.id)
    setActionError('')
    setActionSuccess('')

    try {
      await moderateProposal({
        eventId: proposal.id,
        decision: 'rejected',
        rejectionReason,
      })
      setRejectingProposalId(null)
      setRejectionReason('')
      setActionSuccess(`Propuesta «${proposal.title}» rechazada.`)
      await onModerated()
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'No se pudo rechazar la propuesta.',
      )
    } finally {
      setActingProposalId(null)
    }
  }

  return (
    <section className="admin-section admin-proposals-section">
      <div className="admin-section-heading">
        <div className="admin-icon-wrap">
          <ClipboardList size={20} />
        </div>
        <div>
          <h2>Propuestas pendientes</h2>
          <p>
            {proposals.length === 1
              ? '1 actividad esperando revisión'
              : `${proposals.length} actividades esperando revisión`}
          </p>
        </div>
      </div>

      {error && (
        <p className="admin-error" role="alert">
          {error}
        </p>
      )}
      {actionError && (
        <p className="admin-error" role="alert">
          {actionError}
        </p>
      )}
      {actionSuccess && (
        <p className="admin-success" role="status">
          {actionSuccess}
        </p>
      )}

      {loading ? (
        <p className="admin-empty-state">Cargando propuestas pendientes...</p>
      ) : proposals.length === 0 ? (
        <p className="admin-empty-state">
          No hay propuestas pendientes de moderación en este momento.
        </p>
      ) : (
        <div className="admin-proposals-list">
          {proposals.map((proposal) => {
            const isBusy = actingProposalId === proposal.id
            const isRejecting = rejectingProposalId === proposal.id
            const showImage =
              Boolean(proposal.cover_url) && !brokenImages[proposal.id]
            const safeHref = getSafeExternalHref(proposal.external_url)

            return (
              <article className="admin-proposal-card" key={proposal.id}>
                <div className="admin-proposal-cover">
                  {showImage ? (
                    <img
                      src={proposal.cover_url as string}
                      alt={`Portada de ${proposal.title}`}
                      onError={() =>
                        setBrokenImages((prev) => ({
                          ...prev,
                          [proposal.id]: true,
                        }))
                      }
                    />
                  ) : (
                    <div
                      className={`admin-proposal-cover__placeholder admin-proposal-cover__placeholder--${proposal.category}`}
                      aria-hidden="true"
                    >
                      <CategoryIcon category={proposal.category} size={26} />
                    </div>
                  )}
                </div>

                <div className="admin-proposal-body">
                  <div className="admin-proposal-meta">
                    <span className="admin-proposal-category">
                      {categoryLabel(proposal.category)}
                    </span>
                    <span className="admin-proposal-date">
                      Propuesta el {formatCreatedAt(proposal.created_at)}
                    </span>
                  </div>

                  <h3>{proposal.title}</h3>

                  {proposal.description && (
                    <p className="admin-proposal-description">
                      {proposal.description}
                    </p>
                  )}

                  <div className="admin-proposal-details">
                    <span className="admin-proposal-author">
                      {proposal.author ? <MemberIdentity member={proposal.author} /> : 'Miembro del grupo'}
                    </span>
                    {safeHref && (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="admin-proposal-link"
                      >
                        Abrir enlace de referencia <ExternalLink size={13} />
                      </a>
                    )}
                  </div>

                  {isRejecting ? (
                    <div className="admin-reject-box">
                      <label htmlFor={`reject-reason-${proposal.id}`}>
                        Motivo de rechazo (opcional)
                      </label>
                      <input
                        id={`reject-reason-${proposal.id}`}
                        type="text"
                        maxLength={REJECTION_REASON_MAX_LENGTH}
                        placeholder="Ej. Ya tenemos una actividad similar esta semana"
                        value={rejectionReason}
                        onChange={(event) => setRejectionReason(event.target.value)}
                        disabled={isBusy}
                      />
                      <div className="admin-reject-box__actions">
                        <button
                          type="button"
                          className="admin-action-button action-suspend"
                          onClick={() => void handleConfirmReject(proposal)}
                          disabled={isBusy || actingProposalId !== null}
                        >
                          <XCircle size={14} />
                          {isBusy ? 'Rechazando...' : 'Confirmar rechazo'}
                        </button>
                        <button
                          type="button"
                          className="admin-action-button action-reset"
                          onClick={() => {
                            setRejectingProposalId(null)
                            setRejectionReason('')
                          }}
                          disabled={isBusy}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="admin-proposal-actions">
                      <button
                        type="button"
                        className="admin-action-button action-reactivate"
                        onClick={() => void handleApprove(proposal)}
                        disabled={isBusy || actingProposalId !== null}
                      >
                        <CheckCircle2 size={14} />
                        {isBusy ? 'Procesando...' : 'Aprobar'}
                      </button>
                      <button
                        type="button"
                        className="admin-action-button action-suspend"
                        onClick={() => {
                          setRejectingProposalId(proposal.id)
                          setRejectionReason('')
                          setActionError('')
                          setActionSuccess('')
                        }}
                        disabled={isBusy || actingProposalId !== null}
                      >
                        <XCircle size={14} /> Rechazar
                      </button>
                    </div>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
