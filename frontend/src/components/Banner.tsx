import { Link, useLocation } from "react-router";
import "../styles/theme.css";
import { ShoppingBasket } from "lucide-react";
import AppHomeLink from "./AppHomeLink";

import { useEffect, useState } from "react";
import { getCurrentUser, type UserProfile } from "../services/user";
import { useAuth } from "../auth/AuthContext";
/**
 * Banner appearing on the Active Carts, Cart Creation, Messaging, and Settings pages
 */
function Banner() {
  const location = useLocation();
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
  return (
    <header id="banner">
      <AppHomeLink label="Co-Cart home">
        <ShoppingBasket color="var(--primary-green)"/>
        <span id="logo-title">Co-Cart</span>
      </AppHomeLink>
      <nav id="center-banner-part" aria-label="Dashboard navigation">
        <Link className="banner-button" to="/dashboard" aria-current={location.pathname === "/dashboard" ? "page" : undefined}>Browse Carts</Link>
        <Link className="banner-button" to="/create" aria-current={location.pathname === "/create" ? "page" : undefined}>Start a Cart</Link>
        <Link className="banner-button" to="/messages" aria-current={location.pathname.startsWith("/messages") ? "page" : undefined}>My Carts</Link>
      </nav>
      {profileStatus === "loading" ? (
        <div id="right-banner-part" className="account-pill" role="status">
          Loading account…
        </div>
      ) : profileStatus === "error" ? (
        <Link
          id="right-banner-part" to="/settings" className="account-pill">
          Account
        </Link>
      ) : profile ? (
        <Link
          id="right-banner-part" to="/settings" aria-label="Account Settings" className="account-pill">
          <span className="account-initials" aria-hidden="true">
            {initials}
          </span>
          <span className="name">{displayName}</span>
        </Link>
      ) : (
        <Link
          id="right-banner-part" to="/login" className="account-pill">
          Log In
        </Link>
      )}
    </header>
  );
}

export default Banner
