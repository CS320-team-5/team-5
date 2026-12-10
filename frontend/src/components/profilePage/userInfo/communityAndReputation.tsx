import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { errorMessage, getCommunityReviews } from "../../../services/user";
import { RatingStars } from "./infoBanner";

type ReputationProps = {
  rating?: number | null;
  reviewCounts?: number[];
  publicOverview?: boolean;
};

export default function CommunityAndReputation({
  rating,
  reviewCounts,
  publicOverview = false,
}: ReputationProps) {
  const totalReviews = reviewCounts?.reduce((sum, count) => sum + count, 0);

  return (
    <section className="profile-panel">
      <h2>{publicOverview ? "Reviews" : "Community & reputation"}</h2>
      <div className="profile-reputation-body">
        <div>
          {rating != null ? (
            <div className="profile-rating">
              <span><strong>{rating.toFixed(1)}</strong><small>/5</small></span>
              <span>
                <RatingStars rating={rating} decorative />
                <small>{totalReviews == null ? "Average rating" : `${totalReviews} ${totalReviews === 1 ? "review" : "reviews"} received`}</small>
              </span>
            </div>
          ) : (
            <p className="profile-muted">{rating === null ? "No ratings yet." : publicOverview ? "Public ratings are unavailable." : "Rating unavailable."}</p>
          )}
          {publicOverview && <div className="profile-callout">
            <strong>A community built on trust.</strong>
            <small>Ratings reflect feedback from fellow Co-Cart members.</small>
          </div>}
        </div>
        {(reviewCounts || publicOverview) && (
          <ul className="profile-bars profile-review-bars" aria-label={reviewCounts ? "Rating distribution" : "Rating distribution unavailable"}>
            {[5, 4, 3, 2, 1].map(stars => {
              const count = reviewCounts?.[stars - 1];
              const percentage = totalReviews && count != null ? count / totalReviews * 100 : 0;
              return (
                <li key={stars}>
                  <span aria-label={`${stars} stars`}>{stars} ★</span>
                  <span className="profile-bar"><span style={{ width: `${percentage}%` }} /></span>
                  <span>{count ?? "—"}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {!publicOverview && <div className="profile-callout">
        <strong>Good carts start with good company.</strong>
        <small>Your reviews help build a community people trust.</small>
      </div>}
    </section>
  );
}

export function CommunityReviews({ userId }: { userId: number }) {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<Awaited<ReturnType<typeof getCommunityReviews>>>();
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    getCommunityReviews(userId, page, signal).then(data => {
      if (!signal.aborted) setResult(data);
    }).catch(cause => {
      if (!signal.aborted) setError(errorMessage(cause));
    });
    return () => controller.abort();
  }, [userId, page]);

  function changePage(nextPage: number) {
    setResult(undefined);
    setError("");
    setPage(nextPage);
  }

  return (
    <section className="profile-panel profile-community-reviews" aria-labelledby="community-reviews-heading">
      <h2 id="community-reviews-heading">Community reviews</h2>
      {error && <p role="alert">{error}</p>}
      {!result && !error && <p role="status">Loading community reviews…</p>}
      {result?.reviews.length === 0 && <p>No community reviews yet.</p>}
      {!!result?.reviews.length && (
        <ul className="profile-review-list">
          {result.reviews.map(review => (
            <li key={review.reviewid}>
              <span className="profile-review-avatar" aria-hidden="true">
                {review.author_name.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase()}
              </span>
              <div className="profile-review-body">
                <strong>{review.author_name}</strong>
                <RatingStars rating={review.rating} />
                {review.commentbody && <p>{review.commentbody}</p>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {(page > 1 || result?.has_next) && (
        <nav className="profile-review-pagination" aria-label="Community review pages">
          <button type="button" aria-label="Previous page" disabled={page === 1} onClick={() => changePage(page - 1)}>
            <ChevronLeft size={15} aria-hidden="true" />
          </button>
          <span>Page {page}</span>
          <button type="button" aria-label="Next page" disabled={!result?.has_next} onClick={() => changePage(page + 1)}>
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        </nav>
      )}
    </section>
  );
}
