import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { authErrorMessage, updatePassword } from '../services/auth'
import '../styles/theme.css'
import '../styles/signup.css'

export default function ResetPasswordPage() {
  const { session, status } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [updated, setUpdated] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    if (isSubmitting) return
    if (password !== confirmation) {
      setError('The passwords do not match.')
      return
    }

    setIsSubmitting(true)
    setError('')
    try {
      await updatePassword(password)
      setUpdated(true)
    } catch (requestError) {
      setError(authErrorMessage(requestError, 'password-update'))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <main className="signup-page">
      <header className="signup-header">
        <Link id="left-banner-part" to="/" aria-label="Co-Cart home">
          <span id="logo-title">Co-Cart</span>
        </Link>
        <Link className="login-button" to="/login">Log In</Link>
      </header>
      <div className="signup-content">
        <section className="signup-card" aria-live="polite">
          {status !== 'ready' ? (
            <p role="status">Checking your password reset link…</p>
          ) : updated ? (
            <>
              <h1 className="signup-title">Password updated</h1>
              <p role="status">Your password has been changed. You can continue to Co-Cart.</p>
              <button className="create-account-button" type="button" onClick={() => navigate('/dashboard', { replace: true })}>
                Continue
              </button>
            </>
          ) : !session ? (
            <>
              <h1 className="signup-title">Reset link unavailable</h1>
              <p role="alert">This link may have expired or already been used. Request a new password reset link.</p>
              <Link className="create-account-button" to="/forgot-password">Request a new link</Link>
            </>
          ) : (
            <>
              <h1 className="signup-title">Choose a new password</h1>
              <form onSubmit={handleSubmit}>
                <div className="form-group">
                  <label htmlFor="new-password">New Password</label>
                  <input
                    id="new-password"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <label htmlFor="confirm-password">Confirm New Password</label>
                  <input
                    id="confirm-password"
                    type="password"
                    autoComplete="new-password"
                    minLength={8}
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    required
                  />
                </div>
                {error && <p className="auth-error" role="alert">{error}</p>}
                <button className="create-account-button" type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Updating…' : 'Update Password'}
                </button>
              </form>
            </>
          )}
        </section>
      </div>
      <footer className="signup-footer">Co-Cart</footer>
    </main>
  )
}
