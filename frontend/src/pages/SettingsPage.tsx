// @ts-ignore
import "../styles/settings.css";
// @ts-ignore
import "../styles/dashboard.css";
import Banner from "../components/Banner"
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { authErrorMessage, requestEmailChange, signOut, updatePassword } from "../services/auth";
import {
  deleteCurrentUser,
  getCurrentUser,
  updateCurrentUser,
  type UserProfile,
} from "../services/user";

export default function SettingsPage() {
  const { session, status: authStatus } = useAuth();
  const accessToken = session?.access_token;
  const currentEmail = session?.user?.email ?? "";
  const navigate = useNavigate();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState("");
  const [profileMessage, setProfileMessage] = useState("");
  const [email, setEmail] = useState(currentEmail);
  const [emailSaving, setEmailSaving] = useState(false);
  const [emailError, setEmailError] = useState("");
  const [emailMessage, setEmailMessage] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [signingOut, setSigningOut] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [accountError, setAccountError] = useState("");

  useEffect(() => {
    if (authStatus === "loading") return;
    if (!accessToken) {
      setLoadError("Please sign in to load your profile.");
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    getCurrentUser(accessToken, controller.signal)
      .then((profile) => {
        if (controller.signal.aborted) return;
        setUser(profile);
        setName(profile.name ?? "");
        setLocation(profile.location ?? "");
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(error instanceof Error ? error.message : "Could not load your profile.");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [accessToken, authStatus, retryCount]);

  useEffect(() => setEmail(currentEmail), [currentEmail]);

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || savingProfile) return;
    setProfileError("");
    setProfileMessage("");
    try {
      setSavingProfile(true);
      const profile = await updateCurrentUser(accessToken, {
        name: name.trim(),
        location: location.trim() || null,
      });
      setUser(profile);
      setName(profile.name ?? "");
      setLocation(profile.location ?? "");
      setProfileMessage("Profile changes saved.");
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "Could not save your profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function changeEmail() {
    if (!email.trim() || email.trim() === currentEmail || emailSaving) return;
    setEmailError("");
    setEmailMessage("");
    try {
      setEmailSaving(true);
      await requestEmailChange(email.trim(), new URL("/auth/callback?returnTo=%2Fsettings", window.location.origin).toString());
      setEmailMessage("Check your email to confirm the change. Your sign-in email stays the same until confirmation.");
    } catch (error) {
      setEmailError(error instanceof Error ? error.message : authErrorMessage(error, "email"));
    } finally {
      setEmailSaving(false);
    }
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordSaving) return;
    setPasswordError("");
    setPasswordMessage("");
    if (newPassword.length < 8) {
      setPasswordError("Choose a password with at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("Your new passwords do not match.");
      return;
    }
    try {
      setPasswordSaving(true);
      await updatePassword(newPassword, currentPassword);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPasswordMessage("Your password has been updated.");
    } catch (error) {
      setPasswordError(authErrorMessage(error, "password"));
    } finally {
      setPasswordSaving(false);
    }
  }

  async function handleSignOut() {
    if (signingOut) return;
    setAccountError("");
    try {
      setSigningOut(true);
      await signOut();
      navigate("/", { replace: true });
    } catch {
      setAccountError("Could not sign out. Please try again.");
    } finally {
      setSigningOut(false);
    }
  }

  async function handleDeleteAccount() {
    if (!accessToken || deletingAccount) return;
    if (!window.confirm("Delete your account? This will sign you out and remove your login.")) return;
    setAccountError("");
    try {
      setDeletingAccount(true);
      await deleteCurrentUser(accessToken);
      await signOut();
      navigate("/", { replace: true });
    } catch {
      setAccountError("Could not delete your account. Please try again.");
    } finally {
      setDeletingAccount(false);
    }
  }

  if (loading) {
    return (
      <div className="dashboard-page">
        <Banner />
        <div className="settings-page">
          <p className="settings-state" role="status">Loading your account…</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="dashboard-page">
        <Banner />
        <div className="settings-page">
          <p className="settings-state" role="alert">{loadError}</p>
          <button type="button" onClick={() => setRetryCount((count) => count + 1)}>Try again</button>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="dashboard-page">
        <Banner />
        <div className="settings-page">
          <p className="settings-state">No user profile found.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-page">
      <Banner />
      <main className="settings-page">
        <header className="settings-header">
          <p className="settings-eyebrow">YOUR ACCOUNT</p>
          <h1>Account settings</h1>
          <p className="settings-subtitle">Manage your personal information and how you sign in.</p>
        </header>

        <div className="settings-content">
          <section className="settings-card" aria-labelledby="personal-heading">
            <div className="section-heading">
              <div>
                <span className="section-kicker">PERSONAL DETAILS</span>
                <h2 id="personal-heading">Personal information</h2>
                <p>Update the name and private location on your account.</p>
              </div>
            </div>

            <form id="profile-form" onSubmit={saveProfile}>
              <div className="form-group">
                <label htmlFor="profile-name">Full name</label>
                <input id="profile-name" type="text" maxLength={100} required value={name}
                  onChange={(e) => setName(e.target.value)} />
              </div>
              <div className="form-group">
                <label htmlFor="profile-location">Private location</label>
                <input id="profile-location" type="text" maxLength={100} value={location}
                  onChange={(e) => setLocation(e.target.value)} />
                <small>Only you can view this location.</small>
              </div>
              {profileError && <p className="auth-error" role="alert">{profileError}</p>}
              {profileMessage && <p className="settings-success" role="status">{profileMessage}</p>}
              <button className="save-button profile-save" type="submit" disabled={savingProfile}>
                {savingProfile ? "Saving…" : "Save changes"}
              </button>
            </form>
          </section>

          <section className="settings-card" aria-labelledby="email-heading">
            <div className="section-heading">
              <div>
                <span className="section-kicker">LOGIN & SECURITY</span>
                <h2 id="email-heading">Sign-in email</h2>
                <p>Use this email address to sign in to your account.</p>
              </div>
            </div>
            <form className="email-form" onSubmit={(event) => { event.preventDefault(); void changeEmail(); }}>
              <div className="form-group">
                <label htmlFor="sign-in-email">Email address</label>
                <input id="sign-in-email" type="email" autoComplete="email" maxLength={255} required
                  value={email} onChange={(e) => setEmail(e.target.value)} />
                <small>Your email changes after you confirm the message we send.</small>
              </div>
              {emailError && <p className="auth-error" role="alert">{emailError}</p>}
              {emailMessage && <p className="settings-success" role="status">{emailMessage}</p>}
              <button type="submit" className="secondary-button"
                disabled={emailSaving || !email.trim() || email.trim() === currentEmail}>
                {emailSaving ? "Requesting change…" : "Update email"}
              </button>
            </form>

            <div className="settings-divider" />

            <div className="section-heading password-heading">
              <div>
                <h2 id="password-heading">Password</h2>
                <p>Choose a new password to keep your account secure.</p>
              </div>
              <Link className="password-reset-link" to="/reset-password">Forgot your current password?</Link>
            </div>
            <form className="password-form" onSubmit={changePassword}>
              <div className="form-group">
                <label htmlFor="current-password">Current password</label>
                <input id="current-password" type="password" autoComplete="current-password" required
                  value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} />
              </div>
              <div className="form-group">
                <label htmlFor="new-password">New password</label>
                <input id="new-password" type="password" autoComplete="new-password" minLength={8} required
                  value={newPassword} onChange={(event) => setNewPassword(event.target.value)} />
                <small>Use at least 8 characters.</small>
              </div>
              <div className="form-group">
                <label htmlFor="confirm-new-password">Confirm new password</label>
                <input id="confirm-new-password" type="password" autoComplete="new-password" minLength={8} required
                  value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
              </div>
              {passwordError && <p className="auth-error" role="alert">{passwordError}</p>}
              {passwordMessage && <p className="settings-success" role="status">{passwordMessage}</p>}
              <button type="submit" className="secondary-button" disabled={passwordSaving}>
                {passwordSaving ? "Updating password…" : "Update password"}
              </button>
            </form>
          </section>

          <section className="settings-card account-actions" aria-labelledby="account-actions-heading">
            <div className="section-heading">
              <div>
                <span className="section-kicker">SESSION</span>
                <h2 id="account-actions-heading">Sign out</h2>
                <p>Sign out of Co-Cart on this device.</p>
              </div>
            </div>
            {accountError && <p className="auth-error" role="alert">{accountError}</p>}
            <div className="bottom-actions">
              <button className="text-button" type="button" onClick={handleSignOut}
                disabled={signingOut || deletingAccount}>
                {signingOut ? "Signing out…" : "Sign out"}
              </button>
            </div>
          </section>

          <section className="settings-card danger-card" aria-labelledby="danger-heading">
            <div className="section-heading">
              <div>
                <span className="section-kicker">DANGER ZONE</span>
                <h2 id="danger-heading">Delete account</h2>
                <p>Permanently remove your account and sign-in.</p>
              </div>
            </div>
            <div className="bottom-actions">
              <button className="delete-button" type="button" onClick={handleDeleteAccount}
                disabled={deletingAccount || signingOut}>
                {deletingAccount ? "Deleting…" : "Delete account"}
              </button>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
