import { useEffect, useState } from "react";
import { useParams } from "react-router";
import Banner from "../Banner";
import { useAuth } from "../../auth/AuthContext";
import { errorMessage, getAccountApi, getProfileRatingCounts, getPublicUser, getPublicUserActivity, type PublicUser } from "../../services/user";
import { isVerifiedUser, profileRating } from "./profileFormatting";
import Footer from "./footer";
import InfoBanner from "./userInfo/infoBanner";
import LeaveReview from "./userInfo/leaveReview";
import CommunityAndReputation, { CommunityReviews } from "./userInfo/communityAndReputation";
import CommunityActivity from "./yourStatistics/communityActivity";
import "../../styles/profilePageStyles/privateProfile.css";
import "./publicProfile.css";

export default function PublicProfile() {
  const { userId } = useParams();
  return <PublicProfileContent key={userId} userId={Number(userId)} />;
}

function PublicProfileContent({ userId }: { userId: number }) {
  const [user, setUser] = useState<PublicUser>();
  const { session } = useAuth();
  const accountId = session?.user?.id;
  const [viewer, setViewer] = useState<{ accountId: string; userId: number }>();
  const [reviewCounts, setReviewCounts] = useState<number[]>();
  const [ratingsError, setRatingsError] = useState("");
  const [ratingsRevision, setRatingsRevision] = useState(0);
  const [participation, setParticipation] = useState<Awaited<ReturnType<typeof getPublicUserActivity>>>();
  const [participationError, setParticipationError] = useState("");
  const [profileError, setProfileError] = useState("");
  const validId = Number.isSafeInteger(userId) && userId > 0;

  useEffect(() => {
    if (!validId) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function load() {
      try {
        const profile = await getPublicUser(userId, signal);
        if (signal.aborted) return;
        setUser(profile);
      } catch (error) {
        if (!signal.aborted) setProfileError(errorMessage(error));
      }
    }

    void load();
    return () => controller.abort();
  }, [userId, validId]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const { signal } = controller;
    getPublicUserActivity(userId, signal).then(data => {
      if (!signal.aborted) setParticipation(data);
    }).catch(() => {
      if (!signal.aborted) setParticipationError("Could not load public activity totals.");
    });
    return () => controller.abort();
  }, [user, userId]);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const { signal } = controller;
    setRatingsError("");
    getProfileRatingCounts(userId, signal).then(counts => {
      if (!signal.aborted) setReviewCounts(counts);
    }).catch(error => {
      if (!signal.aborted) setRatingsError(errorMessage(error));
    });
    return () => controller.abort();
  }, [user, userId, ratingsRevision]);

  useEffect(() => {
    if (!user || !accountId) return;
    const controller = new AbortController();
    const { signal } = controller;

    async function loadViewer() {
      try {
        const api = await getAccountApi();
        if (signal.aborted || !api || api.user.id !== accountId) return;
        const profile = await api.profile(signal);
        if (signal.aborted || !accountId) return;
        setViewer({ accountId, userId: profile.userid });
      } catch {
        // Public data remains available if the viewer's profile cannot load.
      }
    }

    void loadViewer();
    return () => controller.abort();
  }, [accountId, user]);

  const rating = profileRating(reviewCounts);

  return (
    <div className="public-profile">
      <Banner />
      <main className="profile-content">
        {!validId && <p role="alert">Invalid profile link.</p>}
        {profileError && <p role="alert">{profileError}</p>}
        {validId && !user && !profileError && <p role="status">Loading profile…</p>}
        {user && (
          <>
            <InfoBanner
              user={user}
              publicOverview
              rating={rating}
              verified={isVerifiedUser(participation?.contributionCount, rating)}
            />
            <div>
              {participationError && <p role="alert">{participationError}</p>}
              {!participation && !participationError && <p className="profile-muted" role="status">Loading public community activity…</p>}
              <CommunityActivity activity={participation} rating={rating} />
            </div>
            {ratingsError && <p role="alert">{ratingsError}</p>}
            <CommunityAndReputation publicOverview rating={rating} reviewCounts={reviewCounts} />
            <CommunityReviews key={ratingsRevision} userId={userId} />
            {(!accountId || (viewer?.accountId === accountId && viewer.userId !== userId)) && (
              <LeaveReview
                key={accountId}
                accountId={accountId}
                targetUserId={userId}
                profileName={user.name?.trim() || `User ${user.userid}`}
                onSubmitted={() => setRatingsRevision(revision => revision + 1)}
              />
            )}
          </>
        )}
      </main>
      <Footer detail={user ? "Public community statistics · All time" : undefined} />
    </div>
  );
}
