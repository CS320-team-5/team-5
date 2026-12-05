export function safeReturnTo(destination, fallback = '/dashboard') {
  const value = typeof destination === 'string'
    ? destination
    : destination && typeof destination.pathname === 'string'
      ? `${destination.pathname}${destination.search || ''}${destination.hash || ''}`
      : ''

  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\')) {
    return fallback
  }
  return value
}

export function getAuthCallbackUrl(returnTo, origin = window.location.origin) {
  const callback = new URL('/auth/callback', origin)
  callback.searchParams.set('returnTo', safeReturnTo(returnTo))
  return callback.toString()
}
