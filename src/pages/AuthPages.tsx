/*
 * Pantallas de autenticación. El acceso público de registro no se ofrece
 * desde las rutas actuales: los usuarios se crean desde el panel admin.
 */

import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Mail, LockKeyhole, UserRound } from 'lucide-react'
import { supabase } from '../lib/supabase'
import Brand from '../components/Brand'

function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="auth-container">
      <section className="auth-card">
        <Link to="/" className="brand">
          <Brand />
        </Link>
        {children}
        <p className="auth-footer">
          Organiza encuentros entre amigos
        </p>
      </section>
    </main>
  )
}

// Inicio de sesión tradicional con correo y contraseña temporal o definitiva.
export function LoginPage() {
  const navigate = useNavigate()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    try {
      const { error: authError } =
        await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })

      if (authError) throw authError

      navigate('/')
    } catch {
      setError('No se pudo iniciar sesión. Comprueba tu correo y contraseña.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <div className="auth-heading">
        <h1>Bienvenido</h1>
        <p>Ingresa a tu comunidad de amigos.</p>
      </div>

      <form onSubmit={handleSubmit} className="auth-form">
        <label htmlFor="login-email">Correo electrónico</label>
        <div className="input-wrapper">
          <Mail size={18} />
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="nombre@correo.com"
            value={email}
            onChange={event => setEmail(event.target.value)}
            required
          />
        </div>

        <label htmlFor="login-password">Contraseña</label>
        <div className="input-wrapper">
          <LockKeyhole size={18} />
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            placeholder="Tu contraseña"
            value={password}
            onChange={event => setPassword(event.target.value)}
            required
          />
        </div>

        {error && <p className="form-error">{error}</p>}

        <button
          className="primary-button"
          type="submit"
          disabled={submitting}
        >
          {submitting ? 'Ingresando...' : 'Iniciar sesión'}
        </button>
      </form>

      <p className="auth-alternative">
        Las cuentas son administradas por el propietario de la comunidad.
        Solicita tus credenciales para acceder.
      </p>
    </AuthLayout>
  )
}

// LEGACY: formulario conservado en el código, pero no está expuesto por App.tsx
// y el registro público está desactivado en Supabase.
export function RegisterPage() {
  const navigate = useNavigate()

  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')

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
      const { data, error: authError } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          data: {
            full_name: name.trim(),
          },
          emailRedirectTo: window.location.origin,
        },
      })

      if (authError) throw authError

      if (data.session) {
        navigate('/')
      } else {
        setMessage(
          'Tu cuenta fue creada. Revisa tu correo y confirma tu dirección. Después podrás ingresar y esperar la aprobación del administrador.'
        )
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el registro.'
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout>
      <div className="auth-heading">
        <h1>Crear cuenta</h1>
        <p>Únete a tu comunidad y organiza encuentros.</p>
      </div>

      <form onSubmit={handleSubmit} className="auth-form">
        <label htmlFor="register-name">Nombre</label>
        <div className="input-wrapper">
          <UserRound size={18} />
          <input
            id="register-name"
            type="text"
            autoComplete="name"
            placeholder="Tu nombre"
            maxLength={80}
            value={name}
            onChange={event => setName(event.target.value)}
            required
          />
        </div>

        <label htmlFor="register-email">Correo electrónico</label>
        <div className="input-wrapper">
          <Mail size={18} />
          <input
            id="register-email"
            type="email"
            autoComplete="email"
            placeholder="nombre@correo.com"
            value={email}
            onChange={event => setEmail(event.target.value)}
            required
          />
        </div>

        <label htmlFor="register-password">Contraseña</label>
        <div className="input-wrapper">
          <LockKeyhole size={18} />
          <input
            id="register-password"
            type="password"
            autoComplete="new-password"
            placeholder="Mínimo 8 caracteres"
            minLength={8}
            value={password}
            onChange={event => setPassword(event.target.value)}
            required
          />
        </div>

        <label htmlFor="confirm-password">Confirmar contraseña</label>
        <div className="input-wrapper">
          <LockKeyhole size={18} />
          <input
            id="confirm-password"
            type="password"
            autoComplete="new-password"
            placeholder="Repite tu contraseña"
            value={confirmPassword}
            onChange={event => setConfirmPassword(event.target.value)}
            required
          />
        </div>

        {error && <p className="form-error">{error}</p>}
        {message && <p className="form-success">{message}</p>}

        <button
          className="primary-button"
          type="submit"
          disabled={submitting}
        >
          {submitting ? 'Creando cuenta...' : 'Crear cuenta'}
        </button>
      </form>

      <p className="auth-alternative">
        ¿Ya tienes cuenta? <Link to="/login">Inicia sesión</Link>
      </p>
    </AuthLayout>
  )
}
