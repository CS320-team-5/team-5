import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Eye, EyeOff, ShoppingBasket } from 'lucide-react'
import { authErrorMessage, requestPasswordReset, updatePassword } from '../services/auth'
import { getAuthCallbackUrl } from '../auth/redirects'
import ThemeToggle from '../components/ThemeToggle'
import '../styles/signup.css'
import theme from '../styles/theme.module.css'

export default function ResetPasswordPage() {
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [sent, setSent] = useState(false)
  const [updated, setUpdated] = useState(false)
  const [error, setError] = useState('')
  const isRecovery = new URLSearchParams(window.location.search).get('mode') === 'recovery'
    || window.location.hash.includes('type=recovery')

  async function handleRequest(event) {
    event.preventDefault()
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address so we can send your reset link.')
      return
    }
    setLoading(true)
    setError('')
    try {
      await requestPasswordReset(email.trim(), getAuthCallbackUrl('/reset-password?mode=recovery'))
      setSent(true)
    } catch (err) {
      setError(authErrorMessage(err, 'reset'))
    } finally {
      setLoading(false)
    }
  }

  async function handleUpdate(event) {
    event.preventDefault()
    if (password.length < 8) {
      setError('Choose a password with at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }
    setLoading(true)
    setError('')
    try {
      await updatePassword(password)
      setUpdated(true)
      window.setTimeout(() => navigate('/dashboard', { replace: true }), 1200)
    } catch (err) {
      setError(authErrorMessage(err, 'reset'))
    } finally {
      setLoading(false)
    }
  }

  const passwordFields = isRecovery && !updated

  return (
    <main className="signup-page">
      <header className="signup-header">
        <Link id="left-banner-part" className={theme["left-banner-part"]} to="/" aria-label="Co-Cart home">
          <ShoppingBasket color="var(--primary-green)" />
          <span id="logo-title" className={theme["logo-title"]}>Co-Cart</span>
        </Link>
        <div className={theme["banner-actions"]}>
          <ThemeToggle />
          <Link className="login-button" to="/login">Log In</Link>
        </div>
      </header>
      <div className="signup-content">
        <section className="signup-card" aria-live="polite">
          {updated ? (
            <>
              <h1 className="signup-title">Password updated</h1>
              <p className="signup-subtitle">Your new password is ready. Taking you to your account…</p>
            </>
          ) : passwordFields ? (
            <>
              <h1 className="signup-title">Choose a new password</h1>
              <p className="signup-subtitle">Use at least 8 characters for your new password.</p>
              <form onSubmit={handleUpdate} noValidate>
                <div className="form-group">
                  <label htmlFor="reset-password">New password</label>
                  <div className="password-input-wrapper">
                    <input id="reset-password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={(e) => { setPassword(e.target.value); setError('') }} placeholder="8+ characters" />
                    <button type="button" className="password-visibility-button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
                  </div>
                  <p className={`password-length-hint ${password.length >= 8 ? 'is-valid' : ''}`}>{password.length >= 8 ? 'Password length looks good' : `${password.length}/8 characters minimum`}</p>
                </div>
                <div className="form-group">
                  <label htmlFor="reset-confirm-password">Confirm new password</label>
                  <div className="password-input-wrapper">
                    <input id="reset-confirm-password" type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" value={confirmPassword} onChange={(e) => { setConfirmPassword(e.target.value); setError('') }} placeholder="Re-enter your password" />
                    <button type="button" className="password-visibility-button" onClick={() => setShowConfirmPassword(!showConfirmPassword)} aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}>{showConfirmPassword ? <EyeOff size={18} /> : <Eye size={18} />}</button>
                  </div>
                  {confirmPassword && <p className={`password-match-feedback ${password === confirmPassword ? 'is-match' : 'is-mismatch'}`} role="status">{password === confirmPassword ? 'Passwords match' : 'Passwords don’t match yet'}</p>}
                </div>
                {error && <p className="auth-error" role="alert">{error}</p>}
                <button className="create-account-button" type="submit" disabled={loading}>{loading ? 'Updating…' : 'Update password'}</button>
              </form>
            </>
          ) : sent ? (
            <>
              <h1 className="signup-title">Check your email</h1>
              <p className="signup-subtitle">If an account exists for {email.trim()}, we sent a password reset link.</p>
              <p className="password-length-hint">The link will return you here to choose a new password.</p>
              <Link className="create-account-button" to="/login">Back to Log In</Link>
            </>
          ) : (
            <>
              <h1 className="signup-title">Reset your password</h1>
              <p className="signup-subtitle">Enter your account email and we’ll send you a reset link.</p>
              <form onSubmit={handleRequest} noValidate>
                <div className="form-group">
                  <label htmlFor="reset-email">Email address</label>
                  <input id="reset-email" type="email" autoComplete="email" value={email} onChange={(e) => { setEmail(e.target.value); setError('') }} placeholder="you@example.com" />
                </div>
                {error && <p className="auth-error" role="alert">{error}</p>}
                <button className="create-account-button" type="submit" disabled={loading}>{loading ? 'Sending link…' : 'Send reset link'}</button>
              </form>
              <p className="login-link"><Link to="/login"><span>Back to Log In</span></Link></p>
            </>
          )}
        </section>
      </div>
      <footer className="signup-footer">Co-Cart</footer>
    </main>
  )
}
