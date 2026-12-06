// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import ResetPasswordPage from './ResetPasswordPage'
import { updatePassword } from '../services/auth'

const authState = { session: { access_token: 'recovery-session' }, status: 'ready' }
vi.mock('../auth/AuthContext', () => ({ useAuth: () => authState }))
vi.mock('../services/auth', () => ({
  authErrorMessage: vi.fn(() => 'Could not update your password. The reset link may have expired; request a new one and try again.'),
  updatePassword: vi.fn(),
}))

beforeEach(() => {
  vi.resetAllMocks()
  authState.session = { access_token: 'recovery-session' }
  authState.status = 'ready'
})
afterEach(cleanup)

test('requires matching passwords before updating the account', async () => {
  const user = userEvent.setup()
  render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)
  await user.type(screen.getByLabelText('New Password'), 'first-password')
  await user.type(screen.getByLabelText('Confirm New Password'), 'different-password')
  await user.click(screen.getByRole('button', { name: 'Update Password' }))
  expect((await screen.findByRole('alert')).textContent).toContain('The passwords do not match.')
  expect(updatePassword).not.toHaveBeenCalled()
})

test('updates password using the recovery session and reports success', async () => {
  updatePassword.mockResolvedValue({ user: { id: 'auth-user' } })
  const user = userEvent.setup()
  render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)
  await user.type(screen.getByLabelText('New Password'), 'new-password-123')
  await user.type(screen.getByLabelText('Confirm New Password'), 'new-password-123')
  await user.click(screen.getByRole('button', { name: 'Update Password' }))
  expect(updatePassword).toHaveBeenCalledWith('new-password-123')
  expect((await screen.findByRole('status')).textContent).toContain('Your password has been changed')
})

test('prompts for a new link when no recovery session was established', () => {
  authState.session = null
  render(<MemoryRouter><ResetPasswordPage /></MemoryRouter>)
  expect(screen.getByRole('heading', { name: 'Reset link unavailable' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Request a new link' }).getAttribute('href')).toBe('/forgot-password')
})
