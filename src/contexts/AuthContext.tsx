/*
 * Contexto global de autenticación. Mantiene sincronizados el usuario de
 * Supabase Auth y su perfil en public.profiles. No almacena contraseñas.
 */


import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'

import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { resolveMemberAvatars } from '../services/memberService'

// Estados posibles de una membresía.
export type MembershipStatus =
  | 'pending'
  | 'approved'
  | 'rejected'
  | 'suspended'

// Información del perfil en PostgreSQL.
export interface Profile {
  id: string
  display_name: string
  avatar_url: string | null
  avatar_path: string | null
  color: string | null
  role: 'admin' | 'member'
  membership_status: MembershipStatus
  must_change_password: boolean
}

// Información disponible para toda la aplicación.
interface AuthContextType {
  user: User | null
  session: Session | null
  profile: Profile | null
  loading: boolean
  profileError: string | null
  refreshProfile: (options?: { background?: boolean }) => Promise<void>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

interface AuthProviderProps {
  children: ReactNode
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<User | null>(null)
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [profileError, setProfileError] = useState<string | null>(null)

  // Evita que una consulta antigua sobrescriba datos más recientes.
  const requestId = useRef(0)

  // Recupera el perfil del usuario autenticado; RLS limita la consulta al perfil permitido.
  const loadProfile = useCallback(async (userId: string) => {
    const currentRequest = ++requestId.current

    const { data, error } = await supabase
      .from('profiles')
      .select(`
        id,
        display_name,
        avatar_url,
        avatar_path,
        color,
        role,
        membership_status,
        must_change_password
      `)
      .eq('id', userId)
      .maybeSingle()

    if (currentRequest !== requestId.current) return

    if (error) {
      setProfile(null)
      setProfileError(error.message)
    } else if (!data) {
      setProfile(null)
      setProfileError('No se encontró el perfil del usuario.')
    } else {
      const [resolved] = await resolveMemberAvatars([data as Profile])
      if (currentRequest !== requestId.current) return
      setProfile(resolved)
      setProfileError(null)
    }

    setLoading(false)
  }, [])

  // Escucha login, logout y renovación de sesión; luego consulta el perfil fuera del callback.
  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession)
      setUser(newSession?.user ?? null)

      if (newSession?.user) {
        setLoading(true)
        setProfileError(null)

        // Evita realizar consultas dentro del callback de Auth.
        window.setTimeout(() => {
          void loadProfile(newSession.user.id)
        }, 0)
      } else {
        requestId.current++
        setProfile(null)
        setProfileError(null)
        setLoading(false)
      }
    })

    return () => {
      requestId.current++
      subscription.unsubscribe()
    }
  }, [loadProfile])

  // Fuerza una nueva lectura del perfil (por ejemplo, después del cambio de contraseña).
  const refreshProfile = useCallback(async (options?: { background?: boolean }) => {
    if (user) {
      if (!options?.background) setLoading(true)
      await loadProfile(user.id)
    }
  }, [user, loadProfile])

  // Cierra la sesión actual en Supabase Auth.
  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut()

    if (error) {
      throw error
    }
  }, [])

  const value = useMemo(
    () => ({
      user,
      session,
      profile,
      loading,
      profileError,
      refreshProfile,
      signOut,
    }),
    [user, session, profile, loading, profileError, refreshProfile, signOut]
  )

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  )
}

// Hook para utilizar la autenticación desde cualquier componente.
export function useAuth() {
  const context = useContext(AuthContext)

  if (!context) {
    throw new Error('useAuth debe utilizarse dentro de AuthProvider')
  }

  return context
}
