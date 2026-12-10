// @ts-ignore
import "../styles/settings.css";
// @ts-ignore
import "../styles/dashboard.css";
import Banner from "../components/Banner"
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { getActiveCart } from "../services/cart";
import { useAuth } from "../auth/AuthContext";
import { authErrorMessage, requestEmailChange, signOut } from "../services/auth";
import {
  deleteCurrentUser,
  errorMessage,
  getAccountApi,
  type UserSettings,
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
          <p>Loading...</p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="dashboard-page">
        <Banner />
        <div className="settings-page">
          <p role="alert">{loadError}</p>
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
          <p>No user profile found.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-page">
    <Banner />
    
    <div className="settings-page">
      <div className="settings-header">
        <div>
          <p className="verified-label">ACCOUNT PROFILE</p>
          <h1>Account & Settings</h1>
          <p className="settings-subtitle">
            Manage your neighborhood identity, settlement handles, and cart
            alerts.
          </p>
        </div>

        <div className="status-pill">
          ● Cart Status: Active in 1 cart
        </div>
      </div>

      <div className="settings-layout">
        {/* LEFT COLUMN */}
        <div className="settings-column">
          <section className="settings-card">
            <div className="card-header">
              <h2>Personal Information</h2>
              <div className="profile-settings-links">
                <Link to="/profile">Your profile</Link>
                <Link to={`/profile/${user.userid}`}>View public profile</Link>
              </div>
            </div>

            <div className="profile-section">
              <div className="profile-avatar">📷</div>

              <div>
                <h3>{name}</h3>
                <p>Member since October 2023</p>

                <div className="address-pill">
                  {location}
                </div>
              </div>
            </div>

            <form id="profile-form" onSubmit={saveProfile}>
              <div className="form-group">
                <label htmlFor="profile-name">Full Name</label>
                <input
                  id="profile-name"
                  type="text"
                  maxLength={100}
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <div className="form-group">
                <label htmlFor="profile-location">Private Location</label>
                <input
                  id="profile-location"
                  type="text"
                  maxLength={100}
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                />
                <small>Only you can view this location.</small>
              </div>
              {profileError && <p className="auth-error" role="alert">{profileError}</p>}
              {profileMessage && <p role="status">{profileMessage}</p>}
            </form>

            <form onSubmit={(event) => { event.preventDefault(); void changeEmail(); }}>
              <div className="form-group">
                <label htmlFor="sign-in-email">Sign-in Email</label>
                <input
                  id="sign-in-email"
                  type="email"
                  autoComplete="email"
                  maxLength={255}
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
                <small>Your sign-in email changes only after you confirm the email sent by Supabase.</small>
                {emailError && <p className="auth-error" role="alert">{emailError}</p>}
                {emailMessage && <p role="status">{emailMessage}</p>}
                <button
                  type="submit"
                  className="save-button"
                  disabled={emailSaving || !email.trim() || email.trim() === currentEmail}
                >
                  {emailSaving ? "Requesting change…" : "Change Sign-in Email"}
                </button>
              </div>
            </form>
          </section>

          <section className="settings-card actions-card">
            <button
              className="save-button"
              type="submit"
              form="profile-form"
              disabled={savingProfile}
            >
              {savingProfile ? "Saving..." : "Save Profile"}
            </button>

            {accountError && <p className="auth-error" role="alert">{accountError}</p>}
            <div className="bottom-actions">
              <button className="text-button" type="button" onClick={handleSignOut} disabled={signingOut || deletingAccount}>
                {signingOut ? "Signing out…" : "Sign Out"}
              </button>

              <button className="delete-button" type="button" onClick={handleDeleteAccount} disabled={deletingAccount || signingOut}>
                {deletingAccount ? "Deleting…" : "Delete Account"}
              </button>
            </div>
          </section>

          
        </div>

        {/* RIGHT COLUMN */}
        <div className="settings-column right-column">
          <AccountPreferences key={user.userid} userId={user.userid} />
        </div>
      </div>
    </div>
    </div>
  );
}

type AccountApi = NonNullable<Awaited<ReturnType<typeof getAccountApi>>>;

const alertLabels = {
  courier_arrival_sms: "Courier arrival SMS",
  nearby_cart_alerts: "Nearby carts opened",
  member_direct_chat_alerts: "Direct messages",
} satisfies Record<keyof UserSettings, string>;

const alertKeys = Object.keys(alertLabels) as (keyof UserSettings)[];


function AccountPreferences({ userId }: { userId: number }) {
  const [api, setApi] = useState<AccountApi>();
  const [alerts, setAlerts] = useState<UserSettings>();
  const [savedAlerts, setSavedAlerts] = useState<UserSettings>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const account = await getAccountApi();
        if (!account || signal.aborted) return;
        setApi(account);
        const settings = await account.settings(signal);
        if (!signal.aborted) {
          setAlerts(settings);
          setSavedAlerts(settings);
        }
      } catch (cause) {
        if (!signal.aborted) setError(errorMessage(cause));
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!api || !alerts || busy) return;
    const changes: Partial<UserSettings> = {};
    for (const key of alertKeys) {
      if (alerts[key] !== savedAlerts?.[key]) changes[key] = alerts[key];
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const updated = await api.updateSettings(changes);
      setAlerts(updated);
      setSavedAlerts(updated);
      setMessage("Alert preferences saved.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {api && <AccountActivity api={api} userId={userId} />}
      <form className="settings-card" onSubmit={save}>
        <h2>Cart Alerts</h2>
        {error && <p role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
        {alerts && alertKeys.map(key => (
          <label className="toggle-row" key={key}>
            <strong>{alertLabels[key]}</strong>
            <input type="checkbox" checked={alerts[key]} disabled={busy} onChange={event =>
              setAlerts({ ...alerts, [key]: event.target.checked })} />
          </label>
        ))}
        {alerts && <button className="save-button" disabled={busy}>Save Alert Preferences</button>}
      </form>
    </>
  );
}

function AccountActivity({ api, userId }: { api: AccountApi; userId: number }) {
  const [counts, setCounts] = useState<{ open: number; past: number }>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([getActiveCart(signal, userId), api.history(signal)]).then(([open, past]) => {
      if (!signal.aborted) setCounts({ open: open.length, past: past.length });
    }).catch(error => {
      if (!signal.aborted) setError(errorMessage(error));
    });
    return () => controller.abort();
  }, [api, userId]);

  return (
    <section className="settings-card">
      <h2>Cart Activity</h2>
      {error && <p role="alert">{error}</p>}
      {!counts && !error && <p role="status">Loading cart activityâ€¦</p>}
      {counts && (
        <>
          <div className="stat-card"><span>Open carts hosted</span><h3>{counts.open}</h3></div>
          <div className="stat-card"><span>Past carts hosted</span><h3>{counts.past}</h3></div>
        </>
      )}
    </section>
  );
}
