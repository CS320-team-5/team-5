import { beforeEach, expect, test, vi } from 'vitest'
import { requestPasswordRecovery, updatePassword } from './auth'
import { supabase } from '../lib/supabase'

vi.mock('../lib/supabase', () => ({
  supabase: {
    auth: {
      resetPasswordForEmail: vi.fn(),
      updateUser: vi.fn(),
    },
  },
}))

beforeEach(() => vi.resetAllMocks())

test('requests Supabase password recovery with the callback redirect', async () => {
  supabase.auth.resetPasswordForEmail.mockResolvedValue({ error: null })
  await requestPasswordRecovery('person@example.com', 'https://cocart.test/auth/callback?returnTo=%2Freset-password')
  expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith(
    'person@example.com',
    { redirectTo: 'https://cocart.test/auth/callback?returnTo=%2Freset-password' },
  )
})

test('updates the password through the active Supabase session', async () => {
  const result = { user: { id: 'auth-user' } }
  supabase.auth.updateUser.mockResolvedValue({ data: result, error: null })
  await expect(updatePassword('new-password-123')).resolves.toEqual(result)
  expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'new-password-123' })
})

test('propagates Supabase recovery errors to the page for user-facing handling', async () => {
  const error = new Error('email rate limit')
  supabase.auth.resetPasswordForEmail.mockResolvedValue({ error })
  await expect(requestPasswordRecovery('person@example.com', 'https://cocart.test/callback')).rejects.toBe(error)
})
