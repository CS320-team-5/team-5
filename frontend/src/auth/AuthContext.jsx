import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { getSession } from '../services/auth'

const AuthContext = createContext({ session: null, status: 'loading', error: null })

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState(null)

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
