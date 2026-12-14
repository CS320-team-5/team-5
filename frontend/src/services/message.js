import { getSession } from './auth'

async function api(path, options = {}, fallback = 'Could not load cart messages.') {
  const session = await getSession()
  if (!session?.access_token) throw new Error('Please log in to use cart messages.')
  const response = await fetch(path, {
    ...options,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = data?.detail
    throw new Error(typeof detail === 'string' ? detail : fallback)
  }
  return data
}

export const getMyProfile = () => api('/api/user/me')
export const getMyMessageCarts = () => api('/api/message/carts')
export const getCartMessages = (id) => api(`/api/message/cart/${id}`)
export const getCartMembers = (id) => api(`/api/cart/${id}/participants`)
export const confirmCartPayment = (id) => api(`/api/cart/${id}/participants/me/payment`, {
  method: 'PUT',
}, 'Could not confirm your payment.')
export const getPublicUser = (id) => api(`/api/user/${id}`)
export const sendCartMessage = (id, text) => api(`/api/message/cart/${id}`, {
  method: 'POST', body: JSON.stringify({ messagetext: text.trim() }),
})
export const updateMyContribution = (id, amount) =>
  api(`/api/cart/${id}/participants/me`, {
    method: 'PATCH',
    body: JSON.stringify({ amountcontributed: amount }),
  })

export const updateCartFields = (id, changes) =>
  api(`/api/cart/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  }, 'Could not update the cart.')

export const transferCartOwner = (id, newOwnerUserid) =>
  api(`/api/cart/${id}/owner`, {
    method: 'PATCH',
    body: JSON.stringify({ new_owner_userid: Number(newOwnerUserid) }),
  }, 'Could not transfer cart ownership.')

export const leaveCart = (id) =>
  api(`/api/cart/${id}/participants/me`, {
    method: 'DELETE',
  }, 'Could not leave the cart.')

export const kickCartParticipant = (cartId, participantUserId) =>
  api(`/api/cart/${cartId}/participants/${participantUserId}`, {
    method: 'DELETE',
  }, 'Could not remove this participant.')

export const updateCartMessage = (id, text) =>
  api(`/api/message/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ messagetext: text.trim() }),
  }, 'Could not edit this message.')

export const deleteCartMessage = (id) =>
  api(`/api/message/${id}`, {
    method: 'DELETE',
  }, 'Could not delete this message.')

export const getCartMessagePage = (id, cursor = null) => {
  const query = new URLSearchParams({ limit: '50' })
  if (cursor) {
    query.set('before_timestamp', cursor.timestamp)
    query.set('before_messageid', String(cursor.messageid))
  }
  return api(`/api/message/cart/${id}/page?${query}`)
}

export const updateCartDetails = (id, changes) =>
  api(`/api/cart/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(changes),
  }, 'Could not update the cart.')

export const cancelCart = id =>
  updateCartDetails(id, { status: 'Canceled' })

export const deleteCart = id =>
  api(`/api/cart/${id}`, {
    method: 'DELETE',
  }, 'Could not delete the cart.')

export const leaveCart = id =>
  api(`/api/cart/${id}/participants/me`, {
    method: 'DELETE',
  }, 'Could not leave the cart.')