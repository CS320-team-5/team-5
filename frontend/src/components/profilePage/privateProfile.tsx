import { useEffect, useState } from "react";
import { Link } from "react-router";
import Banner from "../Banner";
import { supabase } from "../../lib/supabase";
import { errorMessage, getAccountApi, type ProfileActivity, type UserProfile } from "../../services/user";
import OpenCartsSection from "./cartInfo/openCartsSection";
import Footer from "./footer";
import { contributionTotals, isVerifiedUser, profileRating } from "./profileFormatting";
import InfoBanner from "./userInfo/infoBanner";
import UserStatsSection from "./yourStatistics/userStatsSection";
import "../../styles/profilePageStyles/privateProfile.css";

export default function PrivateProfile() {
  const [user, setUser] = useState<UserProfile>();
  const [data, setData] = useState<ProfileActivity>();
  const [status, setStatus] = useState<"loading" | "guest" | "ready">("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    let controller = new AbortController();
    let accountId: string | undefined;
    let refreshTimer: ReturnType<typeof setTimeout>;
    async function load() {
      const { signal } = controller;
      try {
        const api = await getAccountApi();
        if (signal.aborted) return;
        if (!api) {
          setStatus("guest");
          return;
        }
        accountId = api.user.id;
        const profile = await api.profile(signal);
        if (signal.aborted) return;
        setUser(profile);
        const activity = await api.profileActivity(profile.userid, signal);
        if (signal.aborted) return;
        setData(activity);
        setStatus("ready");
      } catch (cause) {
        if (!signal.aborted) {
          setError(errorMessage(cause));
          setStatus("ready");
        }
      }
    }
    void load();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "SIGNED_OUT" && (event !== "SIGNED_IN" || session?.user.id === accountId)) return;
      controller.abort();
      clearTimeout(refreshTimer);
      setUser(undefined);
      setData(undefined);
      setError("");
      setStatus(session ? "loading" : "guest");
      if (session) {
        controller = new AbortController();
        refreshTimer = setTimeout(() => void load(), 0);
      }
    });
    return () => {
      controller.abort();
      clearTimeout(refreshTimer);
      subscription.unsubscribe();
    };
  }, []);

  const rating = profileRating(data?.reviewCounts);
  const { count } = contributionTotals(data);

  return (
    <div className="private-profile">
      <Banner />
      <main className="profile-content">
        {user && (
          <>
            <InfoBanner
              user={user}
              overview
              rating={rating}
              verified={isVerifiedUser(count, rating)}
            />
            <Link
              to={`/profile/${user.userid}`}
              className="public-profile-link"
            >
              View Public Profile
            </Link>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {status === "guest" && <p><Link to="/login">Log in</Link> to view your profile.</p>}
        {status === "loading" && !error && <p role="status">{user ? "Loading your activity…" : "Loading your profile…"}</p>}
        {data && <>
          {!data.contributionsComplete && <p className="profile-muted" role="status">Some cart activity could not be loaded.</p>}
          <UserStatsSection data={data} />
          <OpenCartsSection data={data} />
        </>}
      </main>
      <Footer />
    </div>
  );
}
