import { Navigate, useLocation } from 'react-router'
import { useAuth } from './AuthContext'

export default function RequireAuth({ children }) {
  const { session, status } = useAuth()
  const location = useLocation()

  if (status === 'loading') return <p role="status">Checking your session…</p>
  if (status === 'error') {
    return <p role="alert">Could not restore your session. Reload the page to try again.</p>
  }
  if (!session) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }
  return children
}
