import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { getAuthCallbackUrl, safeReturnTo } from '../auth/redirects'
import { authErrorMessage, requestPasswordRecovery } from '../services/auth'
import '../styles/theme.css'
import '../styles/signup.css'

export default function ForgotPasswordPage() {
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const returnTo = safeReturnTo(location.state?.from)

  async function handleSubmit(event) {
    event.preventDefault()
    if (isSubmitting) return

    setIsSubmitting(true)
    setError('')
    try {
      await requestPasswordRecovery(
        email.trim(),
        getAuthCallbackUrl('/reset-password'),
      )
      // Keep this response the same whether or not the address has an account.
      setSent(true)
    } catch (requestError) {
      setError(authErrorMessage(requestError, 'password-recovery'))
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
        <Link className="login-button" to="/login" state={{ from: returnTo }}>Log In</Link>
      </header>
      <div className="signup-content">
        <section className="signup-card" aria-live="polite">
          {sent ? (
            <>
              <h1 className="signup-title">Check your email</h1>
              <p role="status">If an account uses {email.trim()}, a password reset link is on its way.</p>
              <p>Open the link on this device to choose a new password.</p>
              <div className="auth-action-links">
                <Link to="/login" state={{ from: returnTo }}>Return to Log In</Link>
                <button type="button" onClick={() => setSent(false)}>Use a different email</button>
              </div>
            </>
          ) : (
            <>
              <h1 className="signup-title">Reset your password</h1>
              <p className="signup-subtitle">Enter your account email and we’ll send you a reset link.</p>
              <form onSubmit={handleSubmit}>
                <div className="form-group">
                  <label htmlFor="recovery-email">Email Address</label>
                  <input
                    id="recovery-email"
                    type="email"
                    autoComplete="email"
                    maxLength={255}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </div>
                {error && <p className="auth-error" role="alert">{error}</p>}
                <button className="create-account-button" type="submit" disabled={isSubmitting}>
                  {isSubmitting ? 'Sending…' : 'Send reset link'}
                </button>
              </form>
              <p className="login-link"><Link to="/login" state={{ from: returnTo }}>Back to Log In</Link></p>
            </>
          )}
        </section>
      </div>
      <footer className="signup-footer">Co-Cart</footer>
    </main>
  )
}
