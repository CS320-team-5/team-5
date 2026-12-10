// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import SettingsPage from './SettingsPage'
import { deleteCurrentUser, getCurrentUser, updateCurrentUser } from '../services/user'
import { requestEmailChange, signOut } from '../services/auth'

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
  await screen.findByRole('heading', { name: 'Account & Settings' })
  expect(getCurrentUser).toHaveBeenCalledWith('test-token', expect.any(AbortSignal))
  expect(screen.getByLabelText('Private Location').value).toBe('Private test location')

  await user.clear(screen.getByLabelText('Full Name'))
  await user.type(screen.getByLabelText('Full Name'), 'Casey Updated')
  await user.click(screen.getByRole('button', { name: 'Save Profile' }))

  expect(updateCurrentUser).toHaveBeenCalledWith('test-token', {
    name: 'Casey Updated',
    location: 'Private test location',
  })
  expect(await screen.findByText('Profile changes saved.')).toBeTruthy()
})

test('requests sign-in email changes through Supabase Auth', async () => {
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account & Settings' })
  await user.clear(screen.getByLabelText('Sign-in Email'))
  await user.type(screen.getByLabelText('Sign-in Email'), 'new@example.com')
  await user.click(screen.getByRole('button', { name: 'Change Sign-in Email' }))

  expect(requestEmailChange).toHaveBeenCalledWith(
    'new@example.com',
    expect.stringContaining('/auth/callback?returnTo=%2Fsettings'),
  )
  expect(await screen.findByText(/Your sign-in email stays the same until confirmation/)).toBeTruthy()
})

test('signs out and navigates home', async () => {
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account & Settings' })
  await user.click(screen.getByRole('button', { name: 'Sign Out' }))
  expect(signOut).toHaveBeenCalledOnce()
  expect(await screen.findByText('Public home')).toBeTruthy()
})

test('confirms account deletion, deletes through the API, and signs out', async () => {
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account & Settings' })
  await user.click(screen.getByRole('button', { name: 'Delete Account' }))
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
  expect(await screen.findByRole('heading', { name: 'Account & Settings' })).toBeTruthy()
  expect(getCurrentUser).toHaveBeenCalledTimes(2)
})

test('shows an inline error when the profile update fails', async () => {
  updateCurrentUser.mockRejectedValue(new Error('Profile update failed'))
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account & Settings' })
  await user.click(screen.getByRole('button', { name: 'Save Profile' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Profile update failed')
})

test('shows a clear error when an email change request fails', async () => {
  requestEmailChange.mockRejectedValue(new Error('Email change unavailable'))
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account & Settings' })
  await user.clear(screen.getByLabelText('Sign-in Email'))
  await user.type(screen.getByLabelText('Sign-in Email'), 'new@example.com')
  await user.click(screen.getByRole('button', { name: 'Change Sign-in Email' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Email change unavailable')
})
