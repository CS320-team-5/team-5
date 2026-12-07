import '../styles/signup.css';
import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { authErrorMessage, signIn, signInWithGoogle } from "../services/auth";
import { getAuthCallbackUrl, safeReturnTo } from "../auth/redirects";
import "../styles/theme.css";
import { ShoppingBasket } from "lucide-react";
import GoogleIcon from "../components/GoogleIcon";

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");
  const returnTo = safeReturnTo(location.state?.from);

  async function handleGoogleLogin() {
    setError("");
    try {
      await signInWithGoogle(getAuthCallbackUrl(returnTo));
    } catch (error) {
      setError(authErrorMessage(error, 'login'));
    }
  }

  async function handleLogin(event) {
    event.preventDefault();

    if (isSubmitting) return;

    setError("");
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
        <Link id="left-banner-part" to="/" aria-label="Co-Cart home">
          <ShoppingBasket color="var(--primary-green)"/>
          <span id="logo-title">Co-Cart</span>
        </Link>

        <Link className="login-button" to="/signup">
          Sign Up
        </Link>
      </header>

      <div className="signup-content">
        <div className="signup-card">
          <h2 className="signup-title">Log In</h2>

          <div className="social-buttons">
            <button type="button" onClick={handleGoogleLogin}>
              <GoogleIcon />
              <span>Continue with Google</span>
            </button>
          </div>

          <div className="divider">
            <div className="divider-line"></div>
            <span className="divider-text">OR EMAIL</span>
            <div className="divider-line"></div>
          </div>

          <form onSubmit={handleLogin}>
            <div className="form-group">
              <label htmlFor="login-email">Email Address</label>

              <input
                id="login-email"
                type="email"
                placeholder="you@example.com"
                autoComplete="username"
                maxLength={255}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="login-password">Password</label>

              <input
                id="login-password"
                type="password"
                placeholder="Your password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </div>
            {error && <p className="auth-error" role="alert">{error}</p>}
            <button
              className="create-account-button"
              type="submit"
              disabled={isSubmitting}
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
