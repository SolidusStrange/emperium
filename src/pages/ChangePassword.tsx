/*
 * Flujo obligatorio para cuentas creadas/restablecidas por administración.
 * Supabase Auth cambia la contraseña; el trigger SQL actualiza el indicador
 * must_change_password en el perfil. La página verifica ese resultado.
 */


import { useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import {
  LockKeyhole,
  LogOut,
} from 'lucide-react'

import { supabase } from '../lib/supabase'
import Brand from '../components/Brand'
import { useAuth } from '../contexts/AuthContext'

export function ChangePasswordPage() {
  const navigate = useNavigate()

  const {
    user,
    profile,
    loading,
    refreshProfile,
    signOut,
  } = useAuth()

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  if (loading) {
    return <main className="status-container">Cargando...</main>
  }

  if (!user) {
    return <Navigate to="/login" replace />
  }

  if (!profile) {
    return (
      <main className="status-container">
        No se pudo recuperar tu perfil.
      </main>
    )
  }

  if (!profile.must_change_password) {
    return <Navigate to="/" replace />
  }

  // Actualiza la contraseña del usuario autenticado y comprueba el trigger de PostgreSQL.
  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')

    if (!user) {
        setError('No hay una sesión activa. Inicia sesión nuevamente.')
        return
    }

    if (password.length < 8) {
      setError('La contraseña debe tener al menos 8 caracteres.')
      return
    }

    if (password !== confirmPassword) {
      setError('Las contraseñas no coinciden.')
      return
    }

    setSubmitting(true)

    try {
      const { error: updateError } =
        await supabase.auth.updateUser({
          password,
        })

      if (updateError) throw updateError

      // Comprobamos que el trigger SQL haya actualizado el perfil.
      const { data, error: verificationError } = await supabase
        .from('profiles')
        .select('must_change_password')
        .eq('id', user.id)
        .single()

      if (verificationError) throw verificationError

      if (data.must_change_password) {
        throw new Error(
          'La contraseña cambió, pero no se actualizó el estado del perfil. Contacta al administrador.'
        )
      }

      await refreshProfile()

      navigate('/', { replace: true })
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo actualizar la contraseña.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="auth-container">
      <section className="auth-card">
        <div className="brand">
          <Brand />
        </div>

        <div className="auth-heading">
          <h1>Actualiza tu contraseña</h1>
          <p>
            Tu cuenta utiliza una contraseña temporal.
            Antes de continuar debes establecer una contraseña personal.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>Nueva contraseña</label>

          <div className="input-wrapper">
            <LockKeyhole size={18} />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Mínimo 8 caracteres"
              minLength={8}
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
          </div>

          <label>Confirmar nueva contraseña</label>

          <div className="input-wrapper">
            <LockKeyhole size={18} />
            <input
              type="password"
              autoComplete="new-password"
              placeholder="Repite tu contraseña"
              value={confirmPassword}
              onChange={e => setConfirmPassword(e.target.value)}
              required
            />
          </div>

          <div className="password-note">
            Utiliza una contraseña que no ocupes en otros servicios.
          </div>

          {error && <p className="form-error">{error}</p>}

          <button
            className="primary-button"
            type="submit"
            disabled={submitting}
          >
            {submitting ? 'Actualizando...' : 'Guardar contraseña'}
          </button>
        </form>

        <button
          className="secondary-button"
          onClick={() => void signOut()}
        >
          <LogOut size={16} />
          Cerrar sesión
        </button>

        <p className="auth-footer">
          Seguridad de tu cuenta
        </p>
      </section>
    </main>
  )
}
