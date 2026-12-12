// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import SettingsPage from './SettingsPage'
import { deleteCurrentUser, getCurrentUser, updateCurrentUser } from '../services/user'
import { requestEmailChange, signOut, updatePassword } from '../services/auth'

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    session: {
      access_token: 'test-token',
      user: { email: 'current@example.com' },
    },
    status: 'ready',
  }),
}))
vi.mock('../components/Banner', () => ({ default: () => <header>Banner</header> }))
vi.mock('../services/user', () => ({
  deleteCurrentUser: vi.fn(),
  getCurrentUser: vi.fn(),
  getAccountApi: vi.fn(async () => null),
  updateCurrentUser: vi.fn(),
}))
vi.mock('../services/auth', () => ({
  authErrorMessage: vi.fn(),
  requestEmailChange: vi.fn(),
  signOut: vi.fn(),
  updatePassword: vi.fn(),
}))

const profile = { userid: 4, name: 'Casey Example', location: 'Private test location' }

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <Routes>
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/" element={<p>Public home</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  getCurrentUser.mockResolvedValue(profile)
  updateCurrentUser.mockResolvedValue(profile)
  signOut.mockResolvedValue(undefined)
  updatePassword.mockResolvedValue(undefined)
  requestEmailChange.mockResolvedValue(undefined)
  deleteCurrentUser.mockResolvedValue(undefined)
  vi.stubGlobal('confirm', vi.fn(() => true))
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('loads and saves only the signed-in profile fields through the API', async () => {
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account settings' })
  expect(document.querySelector('.settings-page .profile-avatar')).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Cart Alerts' })).toBeNull()
  expect(screen.queryByRole('checkbox')).toBeNull()
  expect(getCurrentUser).toHaveBeenCalledWith('test-token', expect.any(AbortSignal))
  expect(screen.getByLabelText('Private location').value).toBe('Private test location')

  await user.clear(screen.getByLabelText('Full name'))
  await user.type(screen.getByLabelText('Full name'), 'Casey Updated')
  await user.click(screen.getByRole('button', { name: 'Save changes' }))

  expect(updateCurrentUser).toHaveBeenCalledWith('test-token', {
    name: 'Casey Updated',
    location: 'Private test location',
  })
  expect(await screen.findByText('Profile changes saved.')).toBeTruthy()
})

test('requests sign-in email changes through Supabase Auth', async () => {
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account settings' })
  await user.clear(screen.getByLabelText('Email address'))
  await user.type(screen.getByLabelText('Email address'), 'new@example.com')
  await user.click(screen.getByRole('button', { name: 'Update email' }))

  expect(requestEmailChange).toHaveBeenCalledWith(
    'new@example.com',
    expect.stringContaining('/auth/callback?returnTo=%2Fsettings'),
  )
  expect(await screen.findByText(/Your sign-in email stays the same until confirmation/)).toBeTruthy()
})

test('signs out and navigates home', async () => {
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account settings' })
  await user.click(screen.getByRole('button', { name: 'Sign out' }))
  expect(signOut).toHaveBeenCalledOnce()
  expect(await screen.findByText('Public home')).toBeTruthy()
})

test('confirms account deletion, deletes through the API, and signs out', async () => {
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account settings' })
  await user.click(screen.getByRole('button', { name: 'Delete account' }))
  expect(globalThis.confirm).toHaveBeenCalled()
  expect(deleteCurrentUser).toHaveBeenCalledWith('test-token')
  expect(signOut).toHaveBeenCalledOnce()
  expect(await screen.findByText('Public home')).toBeTruthy()
})

test('shows a recoverable profile load error and retries', async () => {
  getCurrentUser
    .mockRejectedValueOnce(new Error('Profile service unavailable'))
    .mockResolvedValueOnce(profile)
  const user = userEvent.setup()
  renderSettings()
  expect((await screen.findByRole('alert')).textContent).toContain('Profile service unavailable')
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('heading', { name: 'Account settings' })).toBeTruthy()
  expect(getCurrentUser).toHaveBeenCalledTimes(2)
})

test('shows an inline error when the profile update fails', async () => {
  updateCurrentUser.mockRejectedValue(new Error('Profile update failed'))
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account settings' })
  await user.click(screen.getByRole('button', { name: 'Save changes' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Profile update failed')
})

test('shows a clear error when an email change request fails', async () => {
  requestEmailChange.mockRejectedValue(new Error('Email change unavailable'))
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account settings' })
  await user.clear(screen.getByLabelText('Email address'))
  await user.type(screen.getByLabelText('Email address'), 'new@example.com')
  await user.click(screen.getByRole('button', { name: 'Update email' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Email change unavailable')
})

test('changes the password after confirming the current password', async () => {
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account settings' })
  await user.type(screen.getByLabelText('Current password'), 'old-password')
  await user.type(screen.getByLabelText('New password'), 'new-password-123')
  await user.type(screen.getByLabelText('Confirm new password'), 'new-password-123')
  await user.click(screen.getByRole('button', { name: 'Update password' }))

  expect(updatePassword).toHaveBeenCalledWith('new-password-123', 'old-password')
  expect(await screen.findByText('Your password has been updated.')).toBeTruthy()
  expect(screen.getByLabelText('Current password').value).toBe('')
})
