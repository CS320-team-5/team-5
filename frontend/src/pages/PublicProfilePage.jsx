import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useAuth } from '../auth/AuthContext'
import { getCurrentUser } from '../services/user'
import {
  createReview,
  deleteReview,
  getPublicProfile,
  getReviewsForUser,
  updateReview,
} from '../services/review'
import '../styles/profile.css'

export default function PublicProfilePage() {
  const { userId: routeUserId } = useParams()
  const userId = Number(routeUserId)
  const { session, status: authStatus } = useAuth()
  const accessToken = session?.access_token
  const [profile, setProfile] = useState(null)
  const [reviews, setReviews] = useState([])
  const [reviewerNames, setReviewerNames] = useState({})
  const [reviewerLookupFailed, setReviewerLookupFailed] = useState(false)
  const [currentUserId, setCurrentUserId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [identityError, setIdentityError] = useState(false)
  const [rating, setRating] = useState('5')
  const [comment, setComment] = useState('')
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    if (authStatus === 'loading') return undefined
    if (!Number.isInteger(userId) || userId < 1) {
      setLoadError('User profile not found.')
      setLoading(false)
      return undefined
    }

    const controller = new AbortController()
    setLoading(true)
    setLoadError('')
    setIdentityError(false)
    setReviews([])
    setReviewerNames({})
    setReviewerLookupFailed(false)
    const ownProfile = accessToken
      ? getCurrentUser(accessToken, controller.signal)
        .then((value) => ({ value, failed: false }))
        .catch(() => ({ value: null, failed: true }))
      : Promise.resolve({ value: null, failed: false })
    Promise.all([
      getPublicProfile(userId, controller.signal),
      getReviewsForUser(userId, controller.signal),
      ownProfile,
    ])
      .then(([publicProfile, publicReviews, signedInResult]) => {
        if (controller.signal.aborted) return
        setProfile(publicProfile)
        setReviews(publicReviews)
        setCurrentUserId(signedInResult.value?.userid ?? null)
        setIdentityError(Boolean(accessToken && (signedInResult.failed || !signedInResult.value?.userid)))
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setLoadError(requestError instanceof Error ? requestError.message : 'Could not load this profile.')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [accessToken, authStatus, userId])

  useEffect(() => {
    const reviewerIds = [...new Set(reviews
      .map((review) => review.authoruserid)
      .filter((id) => Number.isInteger(id) && id > 0))]
    if (reviewerIds.length === 0) return undefined

    const controller = new AbortController()
    Promise.all(reviewerIds.map(async (reviewerId) => {
      try {
        const reviewer = await getPublicProfile(reviewerId, controller.signal)
        return [reviewerId, reviewer?.name || null]
      } catch {
        return [reviewerId, null]
      }
    })).then((entries) => {
      if (controller.signal.aborted) return
      setReviewerNames(Object.fromEntries(entries))
      setReviewerLookupFailed(entries.some(([, name]) => !name))
    })
    return () => controller.abort()
  }, [reviews])

  const ownReview = reviews.find((review) => review.authoruserid === currentUserId)
  const average = useMemo(() => reviews.length
    ? reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length
    : null, [reviews])

  function beginEdit() {
    if (!ownReview) return
    setRating(String(ownReview.rating))
    setComment(ownReview.commentbody ?? '')
    setEditing(true)
    setError('')
    setNotice('')
  }

  async function submitReview(event) {
    event.preventDefault()
    if (!accessToken || saving) return
    setSaving(true)
    setError('')
    setNotice('')
    const changes = { rating: Number(rating), commentbody: comment.trim() || null }
    try {
      if (editing && ownReview) {
        const updated = await updateReview(accessToken, ownReview.reviewid, changes)
        setReviews((items) => items.map((item) => item.reviewid === updated.reviewid ? updated : item))
        setNotice('Your review was updated.')
      } else {
        const created = await createReview(accessToken, { targetuserid: userId, ...changes })
        setReviews((items) => [created, ...items])
        setNotice('Your review was added.')
      }
      setEditing(false)
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not save your review.')
    } finally {
      setSaving(false)
    }
  }

  async function removeOwnReview() {
    if (!accessToken || !ownReview || saving) return
    if (!window.confirm('Delete your review?')) return
    setSaving(true)
    setError('')
    setNotice('')
    try {
      await deleteReview(accessToken, ownReview.reviewid)
      setReviews((items) => items.filter((item) => item.reviewid !== ownReview.reviewid))
      setEditing(false)
      setComment('')
      setRating('5')
      setNotice('Your review was deleted.')
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not delete your review.')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <main className="public-profile-page" aria-busy="true"><p role="status">Loading profile…</p></main>
  if (loadError) {
    return <main className="public-profile-page"><p role="alert">{loadError}</p><Link to="/dashboard">Back to carts</Link></main>
  }

  const isSelf = currentUserId === profile?.userid
  const canReview = Boolean(accessToken && currentUserId && !isSelf && !identityError)

  return (
    <main className="public-profile-page">
      <header className="public-profile-header">
        <Link to="/dashboard" className="profile-back-link">← Back to carts</Link>
        <p className="profile-eyebrow">COMMUNITY PROFILE</p>
        <h1>{profile?.name || 'Deleted User'}</h1>
        <p className="profile-rating-summary" aria-label="Review summary">
          {average === null ? 'No reviews yet' : `${average.toFixed(1)} out of 5 · ${reviews.length} ${reviews.length === 1 ? 'review' : 'reviews'}`}
        </p>
      </header>

      <section className="profile-reviews" aria-labelledby="reviews-heading">
        <h2 id="reviews-heading">Reviews</h2>
        {reviews.length === 0
          ? <p className="profile-empty">This user has not received a review yet.</p>
          : <ul className="profile-review-list">
            {reviews.map((review) => (
              <li className="profile-review-card" key={review.reviewid}>
                <div className="profile-review-topline">
                  {reviewerNames[review.authoruserid] ? (
                    <Link to={`/users/${review.authoruserid}`} className="review-author-link">
                      {reviewerNames[review.authoruserid]}
                    </Link>
                  ) : (
                    <span className="review-author-name">Community member #{review.authoruserid}</span>
                  )}
                  <span className="profile-stars" aria-label={`${review.rating} out of 5 stars`}>
                    <span aria-hidden="true">{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span>
                    <span className="profile-rating-text">{review.rating}/5</span>
                  </span>
                </div>
                {review.commentbody && <p>{review.commentbody}</p>}
                <time dateTime={review.created_at}>{new Date(review.created_at).toLocaleDateString()}</time>
              </li>
            ))}
          </ul>}
        {reviewerLookupFailed && (
          <p role="status" className="profile-lookup-note">
            Some reviewer names could not be loaded. Their reviews are still shown.
          </p>
        )}
      </section>

      {canReview && (
        <section className="profile-write-review" aria-labelledby="write-review-heading">
          <h2 id="write-review-heading">{ownReview ? 'Your review' : 'Write a review'}</h2>
          {ownReview && !editing ? (
            <div className="profile-own-review-actions">
              <button type="button" onClick={beginEdit}>Edit review</button>
              <button type="button" className="profile-secondary-button" onClick={removeOwnReview} disabled={saving}>Delete review</button>
            </div>
          ) : (
            <form onSubmit={submitReview}>
              <label htmlFor="review-rating">Rating</label>
              <select id="review-rating" value={rating} onChange={(event) => setRating(event.target.value)}>
                {[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} {value === 1 ? 'star' : 'stars'}</option>)}
              </select>
              <label htmlFor="review-comment">Comment <span>(optional, up to 300 characters)</span></label>
              <textarea id="review-comment" value={comment} maxLength={300} onChange={(event) => setComment(event.target.value)} rows={4} aria-describedby="review-comment-count" />
              <span id="review-comment-count" className="profile-character-count">{comment.length}/300</span>
              {error && <p role="alert" className="profile-error">{error}</p>}
              {notice && <p role="status" className="profile-notice">{notice}</p>}
              <div className="profile-own-review-actions">
                <button type="submit" disabled={saving}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Submit review'}</button>
                {editing && <button type="button" className="profile-secondary-button" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>}
              </div>
            </form>
          )}
          {error && ownReview && !editing && <p role="alert" className="profile-error">{error}</p>}
          {notice && ownReview && !editing && <p role="status" className="profile-notice">{notice}</p>}
        </section>
      )}
      {accessToken && isSelf && <p className="profile-self-note">You can review other community members from their profiles.</p>}
      {!accessToken && (
        <section className="profile-sign-in-prompt" aria-label="Sign in to review">
          <p>Have you shared a cart with {profile?.name || 'this member'}?</p>
          <Link to="/login" state={{ from: { pathname: `/users/${userId}` } }}>
            Sign in to leave a review
          </Link>
        </section>
      )}
      {accessToken && !currentUserId && !isSelf && (
        <p role="status" className="profile-identity-note">
          We couldn’t verify your account, so review controls are temporarily unavailable. Refresh the page to try again.
        </p>
      )}
    </main>
  )
}
