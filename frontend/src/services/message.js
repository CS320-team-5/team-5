import { getSession } from './auth'

async function api(path, options = {}, fallback = 'Could not load cart messages.') {
  const session = await getSession()
  if (!session?.access_token) throw new Error('Please log in to use cart messages.')
  let response
  try {
    response = await fetch(path, {
      ...options,
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
    })
  } catch {
    throw new Error('Could not reach CoCart. Check your connection and try again.')
  }
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = data?.detail
    throw new Error(typeof detail === 'string' ? detail : fallback)
  }
  return data
}

export const getMyProfile = () => api('/api/user/me')
export const getMyMessageCarts = () => api('/api/cart/mine')
export const getCartMessages = (id, cursor = null) => {
  const query = new URLSearchParams({ limit: '50' })
  if (cursor) {
    query.set('before_timestamp', cursor.timestamp)
    query.set('before_messageid', String(cursor.messageid))
  }
  return api(`/api/message/cart/${id}?${query}`)
}
export const getCartMembers = (id) => api(`/api/cart/${id}/participants`)
export const confirmCartPayment = (id) => api(`/api/cart/${id}/participants/me/payment`, {
  method: 'PUT',
}, 'Could not confirm your payment.')
export const getPublicUser = (id) => api(`/api/user/${id}`)
export const sendCartMessage = (id, text) => api(`/api/message/cart/${id}`, {
  method: 'POST', body: JSON.stringify({ messagetext: text.trim() }),
})
export const updateCartMessage = (id, text) => api(`/api/message/${id}`, {
  method: 'PATCH', body: JSON.stringify({ messagetext: text.trim() }),
}, 'Could not edit this message.')
export const deleteCartMessage = (id) => api(`/api/message/${id}`, {
  method: 'DELETE',
}, 'Could not delete this message.')
export const updateMyContribution = (id, amount) =>
  api(`/api/cart/${id}/participants/me`, {
    method: 'PATCH',
    body: JSON.stringify({ amountcontributed: amount }),
  })

export const joinMyCart = (id, amount) => api(`/api/cart/${id}/participants`, {
  method: 'POST', body: JSON.stringify({ amountcontributed: amount }),
}, 'Could not join or rejoin this cart.')

export const leaveMyCart = (id) => api(`/api/cart/${id}/participants/me`, {
  method: 'DELETE',
}, 'Could not leave this cart.')

export const updateMyCartStatus = (id, status) => api(`/api/cart/${id}`, {
  method: 'PATCH', body: JSON.stringify({ status }),
}, 'Could not update this cart.')

export const deleteMyCart = (id) => api(`/api/cart/${id}`, {
  method: 'DELETE',
}, 'Could not cancel or delete this cart.')
