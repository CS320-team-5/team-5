import { Link } from "react-router";
// @ts-ignore
import theme from "../styles/theme.module.css"; 
import { ShoppingBasket } from "lucide-react";

import { useContext, useEffect, useState } from "react";
import { getCurrentUser, type UserProfile } from "../services/user";
import { supabase } from "../lib/supabase";
import { AuthContext } from "./AuthProvider";
/**
 * Banner appearing on the Active Carts, Cart Creation, Messaging, and Settings pages
 */
function Banner() {
  
  const { userInfo, loading } = useContext(AuthContext);

  let initials = "U1";
  let displayName = "You";
  if (userInfo?.data) {
    displayName = userInfo.data.name;
    initials = displayName.split(" ").map(name => name[0]).join("");
  }
  //const displayName = "ME";
  return (
    <header className={theme["banner"]}>
      <Link to={userInfo ? "/dashboard" : "/"} className={theme["left-banner-part"]} aria-label="Co-Cart home">
        <ShoppingBasket color="var(--primary-green)"/>
        <span className={theme["logo-title"]}>Co-Cart</span>
      </Link>
      <nav className={theme["center-banner-part"]} aria-label="Dashboard navigation">
        <Link className={theme["banner-button"]} to="/dashboard" aria-current="page">Browse Carts</Link>
        <Link className={theme["banner-button"]} to="/create" aria-current="page">Start a Cart</Link>
        <Link className={theme["banner-button"]} to="/messages" aria-current="page">Messages</Link>
      </nav>
      {loading ? (
        <div className={`${theme["right-banner-part"]} ${theme["account-pill"]}`} role="status">
          Loading account...
        </div>
      ) : userInfo !== null && userInfo.data === null ? (
        <Link
          className={`${theme["right-banner-part"]} ${theme["account-pill"]}`} to="/settings">
          Account
        </Link>
      ) : userInfo !== null && userInfo.data !== null ? (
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
