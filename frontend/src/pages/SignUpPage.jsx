import '../styles/signup.css';
import { Link, useLocation } from 'react-router'
import { useNavigate } from "react-router";
import { ArrowRight, MapPin } from "lucide-react";
import { useState } from 'react';
import { authErrorMessage, resendSignupConfirmation, signInWithGoogle, signUp } from '../services/auth';
import { getAuthCallbackUrl, safeReturnTo } from '../auth/redirects';
import "../styles/theme.css";
import { ShoppingBasket } from "lucide-react";
import GoogleIcon from "../components/GoogleIcon";


export default function SignUpPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [location, setLocation] = useState("");
  const [password, setPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [confirmationSent, setConfirmationSent] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const locationState = useLocation();

  const navigate = useNavigate();
  const returnTo = safeReturnTo(locationState.state?.from);

  async function handleGoogleSignUp() {
    setError("");
    try {
      await signInWithGoogle(getAuthCallbackUrl(returnTo));
    } catch (err) {
      setError(authErrorMessage(err, 'signup'));
    }
  }

  async function handleResendConfirmation() {
    if (resending) return;
    setResending(true);
    setResendMessage("");
    setError("");
    try {
      await resendSignupConfirmation(email.trim(), getAuthCallbackUrl(returnTo));
      setResendMessage("A new verification email was sent.");
    } catch {
      setError("Could not resend the verification email. Try again shortly.");
    } finally {
      setResending(false);
    }
  }


  const handleSignUp = async (e) => {
    e.preventDefault();

    if (loading) {
      return;
    }

    try {
      setLoading(true);
      setError("");

      const data = await signUp(email.trim(), password, {
        name: name.trim(),
        location: location.trim() || null,
      }, getAuthCallbackUrl(returnTo));

      if (!data.user) {
        throw new Error("User creation failed");
      }

      if (data.session) {
        navigate(returnTo, { replace: true });
      } else {
        setConfirmationSent(true);
      }

    } catch (err) {
      console.error(err);
      setError(authErrorMessage(err, 'signup'));
    } finally {
      setLoading(false);
    }
  };
  return (
    <main className="signup-page">

      <header className="signup-header">
        <Link id="left-banner-part" to="/" aria-label="Co-Cart home">
          <ShoppingBasket color="var(--primary-green)"/>
          <span id="logo-title">Co-Cart</span>
        </Link>

        <Link className="login-button" to="/login">
          Log In
        </Link>
      </header>

      <div className="signup-content">
        <div className="signup-card">

          {confirmationSent ? (
            <div aria-live="polite">
              <h2 className="signup-title">Check your email</h2>
              <p role="status">We sent a verification link to {email.trim()}.</p>
              <p>Open that link to verify your email and continue.</p>
              {error && <p role="alert">{error}</p>}
              {resendMessage && <p role="status">{resendMessage}</p>}
              <button type="button" onClick={handleResendConfirmation} disabled={resending}>
                {resending ? "Sending…" : "Resend verification email"}
              </button>
              <Link to="/login" state={{ from: returnTo }}>Go to Log In</Link>
            </div>
          ) : <>
          <h2 className="signup-title">Create Account</h2>

          <p className="signup-subtitle">
            Combine online orders with local people to reduce/eliminate delivery fees.
          </p>

          <div className="social-buttons">
            <button type="button" onClick={handleGoogleSignUp} disabled={loading}>
              <GoogleIcon />
              <span>Continue with Google</span>
            </button>
          </div>

          <div className="divider">
            <div className="divider-line"></div>

            <span className="divider-text">
              OR EMAIL
            </span>

            <div className="divider-line"></div>
          </div>

          <form onSubmit={handleSignUp}>
          <div className="form-group">
            <label htmlFor="signup-name">Full Name</label>

            <input
              type="text"
              id="signup-name"
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Maya Lin"
            />
          </div>

          <div className="form-group">
            <label htmlFor="signup-email">Email Address</label>

            <input
              type="email"
              id="signup-email"
              autoComplete="email"
              maxLength={255}
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
            />
          </div>

          <div className="form-group">
            <label htmlFor="signup-location">Building Address / Zip (optional)</label>

            <div className="address-wrapper">
              <input
                type="text"
                id="signup-location"
                maxLength={100}
                value={location}
                onChange={(e) =>
                  setLocation(e.target.value)
                }
                placeholder="e.g. 75 Montague St or 11201"
              />

              <MapPin
                size={18}
                className="map-icon"
              />
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="signup-password">Password</label>

            <input
              type="password"
              id="signup-password"
              autoComplete="new-password"
              minLength={8}
              required
              value={password}
              onChange={(e) =>
                setPassword(e.target.value)
              }
              placeholder="8+ characters"
            />
          </div>

          {error && <p className="auth-error" role="alert">{error}</p>}

          <button
            type="submit"
            className="create-account-button"
            disabled={loading}
          >
            {loading ? "Creating..." : "Create Account"}
            <ArrowRight size={20} />
          </button>
          </form>

          <p className="login-link">
            Already have an account?
            {" "}
            <Link to="/login" state={{ from: returnTo }}><span>Log in</span></Link>
          </p>
          </>}

        </div>
      </div>

      <footer className="signup-footer">
        Co-Cart
      </footer>

    </main>
  );
}
