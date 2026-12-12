import { Link, NavLink } from "react-router";
import theme from "../styles/theme.module.css";
import { ShoppingBasket } from "lucide-react";
import AppHomeLink from "./AppHomeLink";
import ThemeToggle from "./ThemeToggle";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { getCurrentUser, type UserProfile } from "../services/user";
import { useAuth } from "../auth/AuthContext";

function BannerAccount() {
  const { session, status: authStatus } = useAuth();
  const accessToken = session?.access_token;
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileStatus, setProfileStatus] = useState<
    "loading" | "ready" | "error"
  >("loading");

  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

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

    useEffect(() => {
      function handleClickOutside(
        event: MouseEvent
      ) {
        if (
          menuRef.current &&
          !menuRef.current.contains(
            event.target as Node
          )
        ) {
          setMenuOpen(false);
        }
      }

      document.addEventListener(
        "mousedown",
        handleClickOutside
      );

      return () => {
        document.removeEventListener(
          "mousedown",
          handleClickOutside
        );
      };
    }, []);

  const displayName = profile?.name?.trim() || "Your Account";
  const nameParts = displayName.split(/\s+/);
  const initials = (
    nameParts[0][0] +
    (nameParts.length > 1 ? nameParts[nameParts.length - 1][0] : "")
  ).toUpperCase();
  return profileStatus === "loading" ? (
    <div className={theme["account-pill"]} role="status">
      Loading account…
    </div>
  ) : profileStatus === "error" ? (
    <Link to="/settings" className={theme["account-pill"]}>
      Account
    </Link>
  ) : profile ? (
    <div
      ref={menuRef}
      className={theme["account-menu"]}
    >
      <button
        type="button"
        className={theme["account-pill"]}
        onClick={() =>
          setMenuOpen((open) => !open)
        }
      >
        <span
          className={theme["account-initials"]}
          aria-hidden="true"
        >
          {initials}
        </span>

        <span className={theme.name}>
          {displayName}
        </span>
      </button>

      {menuOpen && (
        <div
          className={theme["account-dropdown"]}
        >
          <Link
            to="/settings"
            className={
              theme["account-dropdown-item"]
            }
            onClick={() =>
              setMenuOpen(false)
            }
          >
            Settings
          </Link>

          <Link
            to="/profile"
            className={
              theme["account-dropdown-item"]
            }
            onClick={() =>
              setMenuOpen(false)
            }
          >
            Profile
          </Link>
        </div>
      )}
    </div>
  ) : (
    <Link to="/login" className={theme["account-pill"]}>
      Log In
    </Link>
  );
}

type BannerProps = {
  publicLinks?: { navigation: ReactNode; account: ReactNode };
};

function Banner({ publicLinks }: BannerProps) {
  return (
    <header id="banner" className={theme.banner}>
      <AppHomeLink label="Co-Cart home">
        <ShoppingBasket color="var(--primary-green)" aria-hidden="true" />
        <span id="logo-title" className={theme["logo-title"]}>Co-Cart</span>
      </AppHomeLink>
      <nav id="center-banner-part" className={theme["center-banner-part"]} aria-label={publicLinks ? "Main navigation" : "Dashboard navigation"}>
        {publicLinks?.navigation}
        <NavLink className={theme["banner-button"]} to="/dashboard">Browse Carts</NavLink>
        {!publicLinks && (
          <>
            <NavLink className={theme["banner-button"]} to="/create">Start a Cart</NavLink>
            <NavLink className={theme["banner-button"]} to="/messages">My Carts</NavLink>
          </>
        )}
      </nav>
      <div id="right-banner-part" className={`${theme["right-banner-part"]} ${theme["banner-actions"]}`}>
        <ThemeToggle />
        {publicLinks ? publicLinks.account : <BannerAccount />}
      </div>
    </header>
  );
}

export default Banner
