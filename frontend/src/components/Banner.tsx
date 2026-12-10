import { Link } from "react-router";
import "../styles/theme.css";
import { ShoppingBasket } from "lucide-react";
import AppHomeLink from "./AppHomeLink";
import ThemeToggle from "./ThemeToggle";

import { useEffect, useState, type ReactNode } from "react";
import { getCurrentUser, type UserProfile } from "../services/user";
import { useAuth } from "../auth/AuthContext";

function BannerAccount() {
  const { session, status: authStatus } = useAuth();
  const accessToken = session?.access_token;
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileStatus, setProfileStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    if (authStatus === "loading") {
      setProfileStatus("loading");
      return () => {
        active = false;
        controller.abort();
      };
    }
    if (authStatus === "error") {
      setProfile(null);
      setProfileStatus("error");
      return () => {
        active = false;
        controller.abort();
      };
    }
    if (!accessToken) {
      setProfile(null);
      setProfileStatus("ready");
      return () => {
        active = false;
        controller.abort();
      };
    }

    async function loadProfile() {
      setProfile(null);
      setProfileStatus("loading");
      try {
        const user = await getCurrentUser(accessToken, controller.signal);
        if (active && !controller.signal.aborted) {
          setProfile(user);
          setProfileStatus("ready");
        }
      } catch {
        if (active && !controller.signal.aborted) {
          setProfileStatus("error");
        }
      }
    }

    void loadProfile();

    return () => {
      active = false;
      controller.abort();
    };
  }, [accessToken, authStatus]);

  const displayName = profile?.name?.trim() || "Your Account";
  const nameParts = displayName.split(/\s+/);
  const initials = (
    nameParts[0][0] +
    (nameParts.length > 1 ? nameParts[nameParts.length - 1][0] : "")
  ).toUpperCase();
  return profileStatus === "loading" ? (
    <div className="account-pill" role="status">
      Loading account…
    </div>
  ) : profileStatus === "error" ? (
    <Link to="/settings" className="account-pill">
      Account
    </Link>
  ) : profile ? (
    <Link to="/settings" aria-label="Account Settings" className="account-pill">
      <span className="account-initials" aria-hidden="true">
        {initials}
      </span>
      <span className="name">{displayName}</span>
    </Link>
  ) : (
    <Link to="/login" className="account-pill">
      Log In
    </Link>
  );
}

type BannerProps = {
  publicLinks?: { navigation: ReactNode; account: ReactNode };
};

function Banner({ publicLinks }: BannerProps) {
  return (
    <header id="banner">
      <AppHomeLink label="Co-Cart home">
        <ShoppingBasket color="var(--primary-green)" aria-hidden="true" />
        <span id="logo-title">Co-Cart</span>
      </AppHomeLink>
      <nav id="center-banner-part" aria-label={publicLinks ? "Main navigation" : "Dashboard navigation"}>
        {publicLinks?.navigation}
        <Link className="banner-button" to="/dashboard" aria-current={publicLinks ? undefined : "page"}>Browse Carts</Link>
        {!publicLinks && (
          <>
            <Link className="banner-button" to="/create" aria-current="page">Start a Cart</Link>
            <Link className="banner-button" to="/messages" aria-current="page">My Carts</Link>
          </>
        )}
      </nav>
      <div id="right-banner-part" className="banner-actions">
        <ThemeToggle />
        {publicLinks ? publicLinks.account : <BannerAccount />}
      </div>
    </header>
  );
}

export default Banner
