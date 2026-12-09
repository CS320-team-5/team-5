import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { getSession } from '../services/auth'

/**
 * @typedef {Object} AuthState
 * @property {import('@supabase/supabase-js').Session | null} session
 * @property {'loading' | 'ready' | 'error'} status
 * @property {unknown} error
 */

/** @type {AuthState} */
const initialAuth = {
  session: null,
  status: 'loading',
  error: null,
}

const AuthContext = createContext(initialAuth)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(initialAuth.session)
  const [status, setStatus] = useState(initialAuth.status)
  const [error, setError] = useState(initialAuth.error)

  useEffect(() => {
    let active = true
    let authEventVersion = 0
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        authEventVersion += 1
        setSession(nextSession)
        setError(null)
        setStatus('ready')
      },
    )

    const initialVersion = authEventVersion
    getSession()
      .then((initialSession) => {
        if (active && authEventVersion === initialVersion) {
          setSession(initialSession)
          setStatus('ready')
        }
      })
      .catch((sessionError) => {
        if (active && authEventVersion === initialVersion) {
          setError(sessionError)
          setStatus('error')
        }
      })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  return (
    <AuthContext.Provider value={{ session, status, error }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}
