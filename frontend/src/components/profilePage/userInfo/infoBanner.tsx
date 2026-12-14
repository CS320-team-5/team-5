import { Check, MapPin, Star } from "lucide-react";
import type { PublicUser, UserProfile } from "../../../services/user";

export function RatingStars({ rating, decorative = false }: { rating: number; decorative?: boolean }) {
  const displayedRating = Number(rating.toFixed(1));
  return (
    <span
      className="profile-stars"
      aria-hidden={decorative || undefined}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : `${displayedRating} out of 5 stars`}
    >
      {Array.from({ length: 5 }, (_, index) => {
        const fill = Math.max(0, Math.min(1, displayedRating - index));
        return (
          <span className="profile-star" key={index}>
            <Star size={12} aria-hidden="true" fill={fill === 1 ? "currentColor" : "none"} />
            {fill > 0 && fill < 1 && (
              <Star
                className="profile-star-fill"
                size={12}
                fill="currentColor"
                aria-hidden="true"
                style={{ clipPath: `inset(0 ${(1 - fill) * 100}% 0 0)` }}
              />
            )}
          </span>
        );
      })}
    </span>
  );
}

export default function InfoBanner({ user, overview = false, publicOverview = false, rating, verified = false }: {
  user: PublicUser | UserProfile;
  overview?: boolean;
  publicOverview?: boolean;
  rating?: number | null;
  verified?: boolean;
}) {
  const name = user.name?.trim() || `User ${user.userid}`;
  return (
    <header className="profile-identity">
      <span className="profile-avatar" aria-hidden="true">{Array.from(name)[0].toUpperCase()}</span>
      <div>
        <h1 className="profile-name">
          {name}
          {verified && <span className="profile-verified-badge" role="img" aria-label="Verified user"><Check size={13} aria-hidden="true" /></span>}
        </h1>
        <div className="profile-meta">
          {overview && "location" in user && user.location && <span><MapPin size={13} />{user.location}</span>}
          {rating != null && <span><RatingStars rating={rating} decorative /> <strong>{rating.toFixed(1)}/5</strong></span>}
        </div>
      </div>
      {overview && <div className="profile-overview"><strong>Your Co-Cart overview</strong><p>A little teamwork. A lot of good shopping.</p></div>}
      {publicOverview && <div className="profile-overview"><strong>Public profile</strong><p>Community activity at a glance.</p></div>}
    </header>
  );
}
