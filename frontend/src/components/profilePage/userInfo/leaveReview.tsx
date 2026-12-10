import { useState, type FormEvent } from "react";
import { Star } from "lucide-react";
import { Link } from "react-router";
import { errorMessage, getAccountApi } from "../../../services/user";

type LeaveReviewProps = {
  accountId?: string;
  targetUserId: number;
  profileName: string;
  onSubmitted: () => void;
};

export default function LeaveReview({ accountId, targetUserId, profileName, onSubmitted }: LeaveReviewProps) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!accountId || !rating || submitting) return;
    setSubmitting(true);
    setSubmitted(false);
    setError("");
    try {
      const api = await getAccountApi();
      if (api?.user.id !== accountId) throw new Error("Sign in again to submit your review.");
      await api.submitProfileReview(targetUserId, rating, comment);
      setRating(0);
      setComment("");
      setSubmitted(true);
      onSubmitted();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section className="profile-panel profile-leave-review" aria-labelledby="leave-review-heading">
      <h2 id="leave-review-heading">Leave a review</h2>
      {!accountId && <p><Link to="/login">Log in</Link> to leave a review.</p>}
      {submitted && <p role="status">Your review was submitted.</p>}
      {accountId && (
        <form onSubmit={submit}>
          <p className="profile-muted">How was your experience shopping with {profileName}?</p>
          <fieldset className="profile-review-picker" disabled={submitting}>
            <legend>Your rating</legend>
            <div className="profile-review-options">
              {[1, 2, 3, 4, 5].map(stars => (
                <label key={stars} className="profile-review-option">
                  <input
                    type="radio"
                    name="profile-review-rating"
                    aria-label={`${stars} ${stars === 1 ? "star" : "stars"}`}
                    checked={rating === stars}
                    onChange={() => setRating(stars)}
                  />
                  <Star size={17} aria-hidden="true" fill={rating >= stars ? "currentColor" : "none"} />
                </label>
              ))}
              <small>{rating ? `${rating} out of 5` : "Select a rating"}</small>
            </div>
          </fieldset>
          <label className="profile-review-label" htmlFor="profile-review-comment">Your review (optional)</label>
          <textarea id="profile-review-comment" aria-describedby="profile-review-visibility" value={comment} onChange={event => setComment(event.target.value)} maxLength={300} disabled={submitting} rows={4} />
          <small id="profile-review-visibility" className="profile-muted">Your name and review appear on this public profile.</small>
          <div className="profile-review-actions">
            <button type="submit" disabled={!rating || submitting}>{submitting ? "Submitting…" : "Submit review"}</button>
          </div>
          {error && <p role="alert">{error}</p>}
        </form>
      )}
    </section>
  );
}
