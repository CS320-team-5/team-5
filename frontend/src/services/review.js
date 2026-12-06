async function request(path, { accessToken, ...options } = {}, signal) {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
    signal,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = data?.detail
    const message = typeof detail === 'string'
      ? detail
      : Array.isArray(detail)
        ? detail.map((item) => item.msg).join('; ')
        : 'Could not complete the review request.'
    throw new Error(message)
  }
  return data
}

export function getPublicProfile(userId, signal) {
  return request(`/api/user/${userId}`, {}, signal)
}

export function getReviewsForUser(userId, signal) {
  return request(`/api/reviews?targetuserid=${encodeURIComponent(userId)}`, {}, signal)
}

export function createReview(accessToken, review) {
  return request('/api/reviews', {
    accessToken,
    method: 'POST',
    body: JSON.stringify(review),
  })
}

export function updateReview(accessToken, reviewId, changes) {
  return request(`/api/reviews/${reviewId}`, {
    accessToken,
    method: 'PATCH',
    body: JSON.stringify(changes),
  })
}

export function deleteReview(accessToken, reviewId) {
  return request(`/api/reviews/${reviewId}`, {
    accessToken,
    method: 'DELETE',
  })
}
