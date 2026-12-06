import "../styles/settings.css";
import Banner from "../components/Banner"
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext";
import { authErrorMessage, requestEmailChange, signOut } from "../services/auth";
import {
  deleteCurrentUser,
  getCurrentUser,
  getCurrentUserSettings,
  updateCurrentUser,
  updateCurrentUserSettings,
  type UserProfile,
  type UserSettings,
} from "../services/user";
import { getPersonalStatistics, type PersonalStatistics } from "../services/statistics";

const defaultSettings: UserSettings = {
  courier_arrival_sms: false,
  nearby_cart_alerts: false,
  member_direct_chat_alerts: false,
};

export default function SettingsPage() {
  const { session, status: authStatus } = useAuth();
  const accessToken = session?.access_token;
  const currentEmail = session?.user?.email ?? "";
  const navigate = useNavigate();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retryCount, setRetryCount] = useState(0);
  const [settings, setSettings] = useState<UserSettings>(defaultSettings);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [settingsMessage, setSettingsMessage] = useState("");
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
  const [statistics, setStatistics] = useState<PersonalStatistics | null>(null);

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
    Promise.all([
      getCurrentUser(accessToken, controller.signal),
      getCurrentUserSettings(accessToken, controller.signal),
    ])
      .then(async ([profile, savedSettings]) => {
        if (controller.signal.aborted) return;
        setUser(profile);
        setName(profile.name ?? "");
        setLocation(profile.location ?? "");
        setSettings(savedSettings);
        try {
          const personalStatistics = await getPersonalStatistics(
            accessToken,
            profile.userid,
            controller.signal,
          );
          if (!controller.signal.aborted) setStatistics(personalStatistics);
        } catch {
          // Statistics are supplementary; account settings remain usable if unavailable.
          if (!controller.signal.aborted) setStatistics(null);
        }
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

  async function saveSettings(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accessToken || savingSettings) return;
    setSettingsError("");
    setSettingsMessage("");
    try {
      setSavingSettings(true);
      const saved = await updateCurrentUserSettings(accessToken, settings);
      setSettings(saved);
      setSettingsMessage("Notification preferences saved.");
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : "Could not save notification preferences.");
    } finally {
      setSavingSettings(false);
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
            Manage your profile, sign-in email, and notification preferences.
          </p>
        </div>

      </div>

      <div className="settings-layout">
        {/* LEFT COLUMN */}
        <div className="settings-column">
          <section className="settings-card">
            <div className="card-header">
              <h2>Personal Information</h2>
              <span className="badge">Public in Carts</span>
            </div>

            <div className="profile-section">
              <div className="profile-avatar" aria-hidden="true">{name.split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join("").toUpperCase()}</div>

              <div>
                <h3>{name}</h3>
                <p>{currentEmail}</p>

                {location && <div className="address-pill">Private location · {location}</div>}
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
                <small className="email-change-note">Email-change verification is still being verified. The email shown above remains the confirmed sign-in address until Supabase completes confirmation.</small>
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
          <section className="settings-card personal-statistics" aria-labelledby="personal-statistics-heading">
            <h2 id="personal-statistics-heading">Your Co-Cart activity</h2>
            {statistics ? (
              <>
                <p className="statistics-context">Based on contributions recorded across your carts.</p>
                <div className="statistics-grid">
                  <div className="stat-card"><span>Total contributions</span><h3>${statistics.total_contributions.toFixed(2)}</h3></div>
                  <div className="stat-card"><span>Average contribution</span><h3>{statistics.average_contribution == null ? "—" : `$${statistics.average_contribution.toFixed(2)}`}</h3></div>
                  <div className="stat-card"><span>Average rating</span><h3>{statistics.average_rating == null ? "No ratings yet" : `${statistics.average_rating.toFixed(1)} / 5`}</h3></div>
                </div>
                <small>Contributions are amounts members recorded for carts; they are not verified spending or savings.</small>
              </>
            ) : (
              <p className="statistics-context">Your personal activity summary is not available right now.</p>
            )}
          </section>
          <form className="settings-card" onSubmit={saveSettings}>
            <h2>Notification Preferences</h2>

            <div className="toggle-row">
              <div>
                <strong>Courier arrival SMS</strong>
                <p>
                  Alert when Co-Cart order is marked as delivered
                </p>
              </div>

              <input aria-label="Courier arrival SMS" type="checkbox" checked={settings.courier_arrival_sms} onChange={(event) => setSettings((value) => ({ ...value, courier_arrival_sms: event.target.checked }))} />
            </div>

            <div className="toggle-row">
              <div>
                <strong>Nearby carts opened</strong>
                <p>
                  Alert when users within 10mi initiate a Co-Cart
                </p>
              </div>

              <input aria-label="Nearby carts opened" type="checkbox" checked={settings.nearby_cart_alerts} onChange={(event) => setSettings((value) => ({ ...value, nearby_cart_alerts: event.target.checked }))} />
            </div>

            <div className="toggle-row">
              <div>
                <strong>Direct Messages</strong>
                <p>
                  Alerts when direct messages are recieved
                </p>
              </div>

              <input aria-label="Direct Messages" type="checkbox" checked={settings.member_direct_chat_alerts} onChange={(event) => setSettings((value) => ({ ...value, member_direct_chat_alerts: event.target.checked }))} />
            </div>
            {settingsError && <p className="auth-error" role="alert">{settingsError}</p>}
            {settingsMessage && <p role="status">{settingsMessage}</p>}
            <button className="save-button settings-save-button" type="submit" disabled={savingSettings}>
              {savingSettings ? "Saving…" : "Save Preferences"}
            </button>
          </form>
        </div>
      </div>
    </div>
    </div>
  );
}
