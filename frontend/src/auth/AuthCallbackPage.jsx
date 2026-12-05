import { useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useAuth } from './AuthContext'
import { safeReturnTo } from './redirects'
import '../styles/theme.css'
import '../styles/signup.css'

export default function AuthCallbackPage() {
  const { session, status } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const queryParams = new URLSearchParams(location.search)
  const fragmentParams = new URLSearchParams(location.hash.replace(/^#/, ''))
  const returnTo = safeReturnTo(
    queryParams.get('returnTo') ?? fragmentParams.get('returnTo'),
  )
  const hasAuthError = ['error', 'error_code'].some(
    (key) => queryParams.has(key) || fragmentParams.has(key),
  )

  useEffect(() => {
    if (status === 'ready' && session && !hasAuthError) {
      navigate(returnTo, { replace: true })
    }
  }, [hasAuthError, navigate, returnTo, session, status])

  const failed = hasAuthError || status === 'error' || (status === 'ready' && !session)

  return (
    <main className="signup-page">
      <div className="signup-content">
        <section className="signup-card" aria-live="polite">
          {failed ? (
            <>
              <h1 className="signup-title">Verification link unavailable</h1>
              <p role="alert">
                This link may have expired or already been used. Return to
                signup to request another verification email.
              </p>
              <div className="auth-action-links">
                <Link className="create-account-button" to="/signup" state={{ from: returnTo }}>
                  Return to Sign Up
                </Link>
                <Link to="/login" state={{ from: returnTo }}>Go to Log In</Link>
              </div>
            </>
          ) : (
            <p role="status">
              {status === 'error' ? 'Could not restore your session.' : 'Verifying your email…'}
            </p>
          )}
        </section>
      </div>
    </main>
  )
}
