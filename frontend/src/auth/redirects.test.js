import { expect, test } from 'vitest'
import { getAuthCallbackUrl, safeReturnTo } from './redirects'

test('preserves an internal path, query, and fragment', () => {
  expect(safeReturnTo({
    pathname: '/messages/14',
    search: '?tab=history',
    hash: '#latest',
  })).toBe('/messages/14?tab=history#latest')
})

test.each(['https://example.com', '//example.com', '\\example.com', null])(
  'uses the fallback for unsafe or missing return targets: %s', (target) => {
    expect(safeReturnTo(target)).toBe('/dashboard')
  },
)

test('includes the safe destination in the Auth callback URL', () => {
  const callback = new URL(getAuthCallbackUrl('/messages/14', 'https://cocart.test'))
  expect(callback.pathname).toBe('/auth/callback')
  expect(callback.searchParams.get('returnTo')).toBe('/messages/14')
})
