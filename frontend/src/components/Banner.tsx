import { Link } from "react-router";
// @ts-ignore
import theme from "../styles/theme.module.css";
import { ShoppingBasket } from "lucide-react";
import AppHomeLink from "./AppHomeLink";

import { useEffect, useState } from "react";
import { getCurrentUser, type UserProfile } from "../services/user";
import { useAuth } from "../auth/AuthContext";
/**
 * Banner appearing on the Active Carts, Cart Creation, Messaging, and Settings pages
 */
function Banner() {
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
    <header className={theme["banner"]}>
      <Link className={theme["left-banner-part"]} to="/" aria-label="Co-Cart home">
        <ShoppingBasket color="var(--primary-green)"/>
        <span className={theme["logo-title"]}>Co-Cart</span>
      </Link>
      <nav className={theme["center-banner-part"]} aria-label="Dashboard navigation">
        <Link className={theme["banner-button"]} to="/dashboard" aria-current="page">Browse Carts</Link>
        <Link className={theme["banner-button"]} to="/create" aria-current="page">Start a Cart</Link>
        <Link className={theme["banner-button"]} to="/messages" aria-current="page">Messages</Link>
      </nav>
      {profileStatus === "loading" ? (
        <div className={`${theme["right-banner-part"]} ${theme["account-pill"]}`} role="status">
          Loading account...
        </div>
      ) : profileStatus === "error" ? (
        <Link
          className={`${theme["right-banner-part"]} ${theme["account-pill"]}`} to="/settings">
          Account
        </Link>
      ) : profile ? (
        <Link
          className={`${theme["right-banner-part"]} ${theme["account-pill"]}`} to="/settings" aria-label="Account Settings">
          <span className={theme["account-initials"]} aria-hidden="true">
            {initials}
          </span>
          <span className={theme["name"]}>{displayName}</span>
        </Link>
      ) : (
        <Link
          className={`${theme["right-banner-part"]} ${theme["account-pill"]}`} to="/login">
          Log In
        </Link>
      )}
    </header>
  );
}

export default Banner
