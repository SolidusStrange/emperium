import type { ReactNode } from 'react'
import { Navigate, Route, Routes, Link, useSearchParams } from 'react-router-dom'
import CalendarPage from './pages/CalendarPage'
import RecommendationsPage from './pages/RecommendationsPage'

import { useAuth } from './contexts/AuthContext'
import { LoginPage } from './pages/AuthPages'
import { ChangePasswordPage } from './pages/ChangePassword'
import AdminPage from './pages/AdminPage'
import PollsPage, { PollsLink } from './pages/PollsPage'
import { AppCredits } from './components/AppCredits'
import Brand from './components/Brand'
import AvatarSettings from './components/AvatarSettings'
import HomeChangelog from './components/HomeChangelog'
import './App.css'

// Pantalla común mientras Supabase verifica la sesión y recupera el perfil.
function LoadingPage() {
  return (
    <main className="status-container">
      <section className="status-card">
        <p>Comprobando tu cuenta...</p>
      </section>
    </main>
  )
}

// Evita que una sesión activa vuelva a las pantallas destinadas a visitantes.
function GuestOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const [params] = useSearchParams()

  if (loading) return <LoadingPage />
  if (user) return <Navigate to={params.has('votar') || params.has('gacha') ? '/calendar?' + params.toString() : '/'} replace />

  return children
}

function PendingPage() {
  const { profile, refreshProfile, signOut, loading } = useAuth()

  return (
    <main className="status-container">
      <section className="status-card">
        <h1>Cuenta pendiente</h1>
        <p>Tu cuenta todavía no está habilitada para ingresar.</p>

        <button
          className="primary-button"
          onClick={() => void refreshProfile()}
          disabled={loading}
        >
          {loading ? 'Consultando...' : 'Actualizar estado'}
        </button>

        <button className="secondary-button" onClick={() => void signOut()}>
          Cerrar sesión
        </button>
        <small>{profile?.display_name}</small>
      </section>
    </main>
  )
}

function RestrictedPage({ reason }: { reason: string }) {
  const { signOut } = useAuth()

  return (
    <main className="status-container">
      <section className="status-card">
        <h1>Acceso no disponible</h1>
        <p>{reason}</p>
        <button className="secondary-button" onClick={() => void signOut()}>
          Cerrar sesión
        </button>
      </section>
    </main>
  )
}

// Dashboard inicial: aplica las restricciones de membresía y ofrece los accesos principales.
function HomePage() {
  const {
    user,
    profile,
    loading,
    profileError,
    refreshProfile,
    signOut,
  } = useAuth()

  if (loading) return <LoadingPage />
  if (!user) return <Navigate to="/login" replace />

  if (profileError) {
    return (
      <main className="status-container">
        <section className="status-card">
          <h1>Error al consultar el perfil</h1>
          <p>{profileError}</p>
          <button className="primary-button" onClick={() => void refreshProfile()}>
            Reintentar
          </button>
        </section>
      </main>
    )
  }

  if (!profile) return <LoadingPage />

  if (profile.membership_status === 'rejected') {
    return <RestrictedPage reason="Tu cuenta no tiene autorización para ingresar." />
  }

  if (profile.membership_status === 'suspended') {
    return <RestrictedPage reason="Tu cuenta se encuentra suspendida." />
  }

  if (profile.must_change_password) {
    return <Navigate to="/change-password" replace />
  }

  if (profile.membership_status === 'pending') {
    return <PendingPage />
  }

  return (
    <main className="status-container home-dashboard">
      <section className="status-card dashboard-card">
        <div className="brand">
          <Brand />
        </div>

        <AvatarSettings />

        <h1>Hola, {profile.display_name}</h1>
        <p>Tu cuenta está habilitada para participar.</p>

        <div className="profile-details">
          <p><strong>Correo:</strong> {user.email}</p>
          <p><strong>Rol:</strong> {profile.role}</p>
          <p><strong>Estado:</strong> {profile.membership_status}</p>
        </div>

        <Link to="/calendar" className="primary-button button-link">
          Abrir calendario
        </Link>
        <PollsLink isAdmin={profile.role === 'admin'} />
        <Link to="/recomendaciones" className="primary-button button-link dashboard-recommendations-link">
          Recomendaciones
        </Link>

        {profile.role === 'admin' && (
          <Link to="/admin" className="primary-button button-link">
            Panel administrativo
          </Link>
        )}

        <button className="secondary-button" onClick={() => void signOut()}>
          Cerrar sesión
        </button>

        <AppCredits />
      </section>
      <HomeChangelog />
    </main>
  )
}

// Protección visual de la ruta administrativa. La seguridad real también está en la Edge Function/RLS.
function AdminOnly({ children }: { children: ReactNode }) {
  const { user, profile, loading } = useAuth()

  if (loading) return <LoadingPage />
  if (!user) return <Navigate to="/login" replace />

  if (
    !profile ||
    profile.role !== 'admin' ||
    profile.membership_status !== 'approved' ||
    profile.must_change_password
  ) {
    return <Navigate to="/" replace />
  }

  return children
}

function PollsRoute() {
  const { user, profile, loading } = useAuth()
  if (loading) return <LoadingPage />
  if (!user) return <Navigate to="/login" replace />
  if (!profile || profile.membership_status !== 'approved' || profile.must_change_password) {
    return <Navigate to="/" replace />
  }
  return <PollsPage key={user.id} isAdmin={profile.role === 'admin'} />
}

function RecommendationsRoute() {
  const { user, profile, loading } = useAuth()
  if (loading) return <LoadingPage />
  if (!user) return <Navigate to="/login" replace />
  if (!profile || profile.membership_status !== 'approved' || profile.must_change_password) {
    return <Navigate to="/" replace />
  }
  return <RecommendationsPage key={user.id} userId={user.id} />
}

// Mapa de rutas de la aplicación. Las páginas protegidas validan su sesión y permisos.
function App() {
  return (
    <Routes>
      <Route
        path="/calendar"
        element={<CalendarPage />}
      />
      <Route path="/" element={<HomePage/>} />
      <Route path="/votaciones" element={<PollsRoute />} />
      <Route path="/recomendaciones" element={<RecommendationsRoute />} />
      <Route
        path="/login"
        element={
          <GuestOnly>
            <LoginPage />
          </GuestOnly>
        }
      />
      <Route path="/change-password" element={<ChangePasswordPage />} />
      <Route
        path="/admin"
        element={
          <AdminOnly>
            <AdminPage />
          </AdminOnly>
        }
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export default App
