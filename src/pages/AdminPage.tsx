/*
 * Panel de administración de miembros. El navegador invoca la Edge Function
 * admin-users; nunca usa una clave privilegiada ni modifica auth.users directamente.
 */

import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  Copy,
  KeyRound,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  UserPlus,
  Users,
} from 'lucide-react'
import PendingProposalsSection from '../components/PendingProposalsSection'
import { supabase } from '../lib/supabase'
import { loadPendingProposals } from '../services/proposalService'
import Brand from '../components/Brand'
import MemberIdentity from '../components/MemberIdentity'
import { resolveMemberAvatars } from '../services/memberService'
import type { PendingProposal } from '../types/calendar'
import './AdminPage.css'

interface Member {
  id: string
  display_name: string
  avatar_url: string | null
  avatar_path?: string | null
  color: string | null
  email: string
  role: 'admin' | 'member'
  membership_status: 'pending' | 'approved' | 'rejected' | 'suspended'
  must_change_password: boolean
  created_at: string
}

interface TemporaryCredentials {
  displayName: string
  email: string
  password: string
  purpose: 'created' | 'reset'
  accountRemainsSuspended?: boolean
}

interface CreateMemberResponse {
  user: {
    id: string
    email: string
    displayName: string
    role: string
    membershipStatus: string
    mustChangePassword: boolean
  }
  temporaryPassword: string
}

interface MemberActionResponse {
  success?: boolean
  message?: string
  user?: { id: string; displayName: string }
  temporaryPassword?: string
  accountRemainsSuspended?: boolean
  error?: string
}

// Extrae, cuando es posible, el mensaje devuelto por la Edge Function.
async function getFunctionErrorMessage(error: unknown): Promise<string> {
  if (error && typeof error === 'object' && 'context' in error) {
    const context = (error as { context?: unknown }).context

    if (context instanceof Response) {
      try {
        const body = await context.clone().json() as { error?: string }
        if (body.error) return body.error
      } catch {
        // Usa el mensaje general de FunctionsError.
      }
    }
  }

  if (error instanceof Error) return error.message
  return 'Ocurrió un error al comunicarse con el servidor.'
}

function statusLabel(status: Member['membership_status']) {
  const labels: Record<Member['membership_status'], string> = {
    pending: 'Pendiente',
    approved: 'Aprobado',
    rejected: 'Rechazado',
    suspended: 'Suspendido',
  }
  return labels[status]
}

export default function AdminPage() {
  const [members, setMembers] = useState<Member[]>([])
  const [loadingMembers, setLoadingMembers] = useState(true)
  const [loadingCreate, setLoadingCreate] = useState(false)
  const [actingMemberId, setActingMemberId] = useState<string | null>(null)
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [pageError, setPageError] = useState('')
  const [formError, setFormError] = useState('')
  const [actionSuccess, setActionSuccess] = useState('')
  const [temporaryCredentials, setTemporaryCredentials] = useState<TemporaryCredentials | null>(null)
  const [copied, setCopied] = useState(false)
  const [pendingProposals, setPendingProposals] = useState<PendingProposal[]>([])
  const [loadingProposals, setLoadingProposals] = useState(true)
  const [proposalsError, setProposalsError] = useState('')

  // Consulta el listado consolidado que entrega la Edge Function (Auth + profiles).
  const loadMembers = useCallback(async () => {
    setLoadingMembers(true)
    setPageError('')

    const { data, error } = await supabase.functions.invoke<{ members: Member[] }>(
      'admin-users',
      { body: { action: 'list' } },
    )

    if (error) {
      setPageError(await getFunctionErrorMessage(error))
      setLoadingMembers(false)
      return
    }

    setMembers(await resolveMemberAvatars(data?.members ?? []))
    setLoadingMembers(false)
  }, [])

  const loadProposals = useCallback(async () => {
    setLoadingProposals(true)
    setProposalsError('')

    try {
      const items = await loadPendingProposals()
      setPendingProposals(items)
    } catch (error) {
      setProposalsError(
        error instanceof Error
          ? error.message
          : 'No se pudieron cargar las propuestas pendientes.',
      )
    } finally {
      setLoadingProposals(false)
    }
  }, [])

  useEffect(() => {
    void loadMembers()
    void loadProposals()
  }, [loadMembers, loadProposals])

  // Solicita a la Edge Function crear un usuario confirmado con clave temporal aleatoria.
  // La contraseña se muestra una sola vez y debe entregarse por un canal privado.
  async function handleCreateMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError('')
    setActionSuccess('')
    setTemporaryCredentials(null)
    setCopied(false)

    if (!displayName.trim() || !email.trim()) {
      setFormError('Completa el nombre y el correo electrónico.')
      return
    }

    setLoadingCreate(true)

    const { data, error } = await supabase.functions.invoke<CreateMemberResponse>(
      'admin-users',
      {
        body: {
          action: 'create',
          displayName: displayName.trim(),
          email: email.trim(),
        },
      },
    )

    if (error) {
      setFormError(await getFunctionErrorMessage(error))
      setLoadingCreate(false)
      return
    }

    if (!data?.temporaryPassword || !data.user) {
      setFormError('La función respondió sin entregar las credenciales temporales.')
      setLoadingCreate(false)
      return
    }

    setTemporaryCredentials({
      displayName: data.user.displayName,
      email: data.user.email,
      password: data.temporaryPassword,
      purpose: 'created',
    })
    setDisplayName('')
    setEmail('')
    setLoadingCreate(false)
    await loadMembers()
  }

  // Suspende/reactiva miembros o restablece su contraseña mediante acciones del servidor.
  async function handleMemberAction(
    action: 'suspend' | 'reactivate' | 'reset_password',
    member: Member,
  ) {
    const descriptions = {
      suspend: `¿Suspender a ${member.display_name}? No podrá iniciar sesión ni acceder a la comunidad.`,
      reactivate: `¿Reactivar a ${member.display_name}? Recuperará el acceso a la comunidad.`,
      reset_password: `¿Restablecer la contraseña de ${member.display_name}? Se generará una nueva contraseña temporal y se cerrarán las sesiones mediante el bloqueo temporal de la cuenta.`,
    }

    if (!window.confirm(descriptions[action])) return

    setActingMemberId(member.id)
    setPageError('')
    setActionSuccess('')
    setTemporaryCredentials(null)
    setCopied(false)

    const { data, error } = await supabase.functions.invoke<MemberActionResponse>(
      'admin-users',
      { body: { action, userId: member.id } },
    )

    if (error) {
      setPageError(await getFunctionErrorMessage(error))
      setActingMemberId(null)
      return
    }

    if (data?.error) {
      setPageError(data.error)
      setActingMemberId(null)
      return
    }

    if (action === 'reset_password') {
      if (!data?.temporaryPassword || !data.user) {
        setPageError('No se recibió la nueva contraseña temporal.')
        setActingMemberId(null)
        return
      }

      setTemporaryCredentials({
        displayName: data.user.displayName,
        email: member.email,
        password: data.temporaryPassword,
        purpose: 'reset',
        accountRemainsSuspended: data.accountRemainsSuspended,
      })
    } else {
      setActionSuccess(data?.message ?? 'Operación completada.')
    }

    await loadMembers()
    setActingMemberId(null)
  }

  // Copia la contraseña temporal recién generada; no se vuelve a recuperar después.
  async function copyTemporaryPassword() {
    if (!temporaryCredentials) return

    try {
      await navigator.clipboard.writeText(temporaryCredentials.password)
      setCopied(true)
    } catch {
      setFormError('No se pudo copiar. Selecciona y copia la contraseña manualmente.')
    }
  }

  return (
    <main className="admin-page">
      <header className="admin-header">
        <div>
          <Link to="/" className="admin-back-link">
            <ArrowLeft size={16} /> Volver al inicio
          </Link>
          <div className="admin-eyebrow admin-brand"><Brand /></div>
          <h1>Administración de miembros</h1>
          <p className="admin-subtitle">
            Crea cuentas privadas y administra el acceso de la comunidad.
          </p>
        </div>
        <button
          type="button"
          className="admin-refresh-button"
          onClick={() => {
            void loadMembers()
            void loadProposals()
          }}
          disabled={loadingMembers || loadingProposals}
          aria-label="Actualizar panel administrativo"
        >
          <RefreshCw size={17} />
          Actualizar
        </button>
      </header>

      <PendingProposalsSection
        proposals={pendingProposals}
        loading={loadingProposals}
        error={proposalsError}
        onModerated={loadProposals}
      />

      <section className="admin-section admin-create-section">
        <div className="admin-section-heading">
          <div className="admin-icon-wrap"><UserPlus size={20} /></div>
          <div>
            <h2>Crear miembro</h2>
            <p>La contraseña temporal se genera automáticamente y se muestra una sola vez.</p>
          </div>
        </div>

        <form className="admin-create-form" onSubmit={handleCreateMember}>
          <div className="admin-form-field">
            <label htmlFor="member-name">Nombre visible</label>
            <input
              id="member-name"
              type="text"
              maxLength={80}
              autoComplete="name"
              placeholder="Nombre de la persona"
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              required
            />
          </div>

          <div className="admin-form-field">
            <label htmlFor="member-email">Correo electrónico</label>
            <input
              id="member-email"
              type="email"
              autoComplete="off"
              placeholder="persona@correo.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </div>

          {formError && <p className="admin-error" role="alert">{formError}</p>}

          <button className="primary-button admin-submit-button" type="submit" disabled={loadingCreate}>
            {loadingCreate ? 'Creando cuenta...' : 'Crear cuenta y generar contraseña'}
          </button>
        </form>

        {temporaryCredentials && (
          <div className="temporary-credentials" aria-live="polite">
            <div>
              <h3>{temporaryCredentials.purpose === 'created' ? 'Cuenta creada' : 'Contraseña restablecida'}</h3>
              <p>{temporaryCredentials.displayName} · {temporaryCredentials.email}</p>
            </div>
            <p className="temporary-warning">
              Guarda esta contraseña y entrégala al miembro por un canal privado. No volverá a mostrarse.
            </p>
            <div className="temporary-password-row">
              <code>{temporaryCredentials.password}</code>
              <button type="button" className="admin-copy-button" onClick={() => void copyTemporaryPassword()}>
                <Copy size={16} /> {copied ? 'Copiada' : 'Copiar'}
              </button>
            </div>
            <p className="temporary-state">
              {temporaryCredentials.accountRemainsSuspended
                ? 'La cuenta continúa suspendida. La contraseña se solicitará cuando sea reactivada.'
                : 'La cuenta deberá cambiar esta contraseña temporal al iniciar sesión.'}
            </p>
            <button
              type="button"
              className="admin-dismiss-button"
              onClick={() => {
                setTemporaryCredentials(null)
                setCopied(false)
              }}
            >
              Ocultar credenciales
            </button>
          </div>
        )}
      </section>

      <section className="admin-section">
        <div className="admin-section-heading">
          <div className="admin-icon-wrap"><Users size={20} /></div>
          <div>
            <h2>Miembros registrados</h2>
            <p>{members.length} cuentas en la comunidad</p>
          </div>
        </div>

        {pageError && <p className="admin-error" role="alert">{pageError}</p>}
        {actionSuccess && <p className="admin-success" role="status">{actionSuccess}</p>}

        {loadingMembers ? (
          <p className="admin-empty-state">Cargando miembros...</p>
        ) : members.length === 0 ? (
          <p className="admin-empty-state">Todavía no hay miembros registrados.</p>
        ) : (
          <div className="admin-members-list">
            {members.map((member) => {
              const isBusy = actingMemberId === member.id
              const isRegularMember = member.role === 'member'

              return (
                <article className="admin-member-row" key={member.id}>
                  <div className="admin-member-main">
                    <MemberIdentity member={member} bar />
                    <span>{member.email || 'Sin correo disponible'}</span>
                    <small>{member.role === 'admin' ? 'Administrador' : 'Miembro'}</small>
                  </div>
                  <div className="admin-member-statuses">
                    <span className={`admin-status status-${member.membership_status}`}>
                      {statusLabel(member.membership_status)}
                    </span>
                    <span className={`admin-password-status ${member.must_change_password ? 'password-pending' : 'password-ready'}`}>
                      {member.must_change_password ? 'Cambio de clave pendiente' : 'Contraseña configurada'}
                    </span>
                    {isRegularMember && (
                      <div className="admin-member-actions">
                        {member.membership_status === 'approved' && (
                          <button
                            type="button"
                            className="admin-action-button action-suspend"
                            onClick={() => void handleMemberAction('suspend', member)}
                            disabled={isBusy || actingMemberId !== null}
                          >
                            <PauseCircle size={14} /> Suspender
                          </button>
                        )}
                        {member.membership_status === 'suspended' && (
                          <button
                            type="button"
                            className="admin-action-button action-reactivate"
                            onClick={() => void handleMemberAction('reactivate', member)}
                            disabled={isBusy || actingMemberId !== null}
                          >
                            <PlayCircle size={14} /> Reactivar
                          </button>
                        )}
                        {['approved', 'suspended'].includes(member.membership_status) && (
                          <button
                            type="button"
                            className="admin-action-button action-reset"
                            onClick={() => void handleMemberAction('reset_password', member)}
                            disabled={isBusy || actingMemberId !== null}
                          >
                            <KeyRound size={14} /> Restablecer clave
                          </button>
                        )}
                        {isBusy && <small className="admin-action-loading">Procesando...</small>}
                      </div>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </main>
  )
}
