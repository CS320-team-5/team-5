import '../styles/signup.css';
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  authErrorMessage,
  signIn,
  signInWithGoogle,
} from "../services/auth";
import {
  getAuthCallbackUrl,
  safeReturnTo,
} from "../auth/redirects";
import theme from "../styles/theme.module.css";
import { ShoppingBasket } from "lucide-react";
import GoogleIcon from "../components/GoogleIcon";
import ThemeToggle from "../components/ThemeToggle";

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState("");
  const returnTo = safeReturnTo(location.state?.from);

  async function handleGoogleLogin() {
    if (googleLoading) return;
    setError("");
    setGoogleLoading(true);
    try {
      await signInWithGoogle(getAuthCallbackUrl(returnTo));
    } catch (error) {
      setError(authErrorMessage(error, 'login'));
      setGoogleLoading(false);
    }
  }

  async function handleLogin(event) {
    event.preventDefault();

    if (isSubmitting) return;

    setError("");
    if (!email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Enter a valid email address, such as name@example.com.");
      return;
    }
    if (!password) {
      setError("Enter your password to continue.");
      return;
    }
    setIsSubmitting(true);

    try {
      const data = await signIn(email.trim(), password);

      if (!data.session) {
        throw new Error("Login did not create a session. Please try again.");
      }

      navigate(safeReturnTo(location.state?.from), { replace: true });
    } catch (error) {
      setError(authErrorMessage(error, 'login'));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="signup-page">
      <header className="signup-header">
        <Link id="left-banner-part" className={theme["left-banner-part"]} to="/" aria-label="Co-Cart home">
          <ShoppingBasket color="var(--primary-green)"/>
          <span id="logo-title" className={theme["logo-title"]}>Co-Cart</span>
        </Link>

        <div className={theme["banner-actions"]}>
          <ThemeToggle />
          <Link className="login-button" to="/signup">Sign Up</Link>
        </div>
      </header>

      <div className="signup-content">
        <div className="signup-card">
          <h2 className="signup-title">Log In</h2>

          <div className="social-buttons">
            <button type="button" onClick={handleGoogleLogin} disabled={googleLoading || isSubmitting}>
              <GoogleIcon />
              <span>{googleLoading ? 'Connecting…' : 'Continue with Google'}</span>
            </button>
          </div>

          <div className="divider">
            <div className="divider-line"></div>
            <span className="divider-text">OR EMAIL</span>
            <div className="divider-line"></div>
          </div>

          <form onSubmit={handleLogin} noValidate>
            <div className="form-group">
              <label htmlFor="login-email">Email Address</label>

              <input
                id="login-email"
                type="email"
                placeholder="you@example.com"
                autoComplete="username"
                maxLength={255}
                value={email}
                onChange={(event) => { setEmail(event.target.value); setError(""); }}
              />
            </div>

            <div className="form-group">
              <label htmlFor="login-password">Password</label>

              <div className="password-input-wrapper">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  placeholder="Your password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => { setPassword(event.target.value); setError(""); }}
                />
                <button
                  type="button"
                  className="password-visibility-button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </div>
            <p className="forgot-password-link"><Link to="/reset-password" state={{ from: location.state?.from }}>Forgot password?</Link></p>
            {error && <p className="auth-error" role="alert">{error}</p>}
            <button
              className="create-account-button"
              type="submit"
              disabled={isSubmitting || googleLoading}
            >
              {isSubmitting ? "Logging in..." : "Log In"}
              <ArrowRight size={20} />
            </button>
          </form>

          <p className="login-link">
            Don't have an account?
            {" "}
            <Link to="/signup" state={{ from: location.state?.from }}><span>Sign Up</span></Link>
          </p>
        </div>
      </div>
      <footer className="signup-footer">Co-Cart</footer>
    </main>
  );
}
