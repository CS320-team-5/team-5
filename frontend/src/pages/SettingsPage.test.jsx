// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import SettingsPage from './SettingsPage'
import { deleteCurrentUser, getCurrentUser, getCurrentUserSettings, updateCurrentUser, updateCurrentUserSettings } from '../services/user'
import { requestEmailChange, signOut } from '../services/auth'
import { getPersonalStatistics } from '../services/statistics'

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
  getCurrentUserSettings: vi.fn(),
  updateCurrentUser: vi.fn(),
  updateCurrentUserSettings: vi.fn(),
}))
vi.mock('../services/auth', () => ({
  authErrorMessage: vi.fn(),
  requestEmailChange: vi.fn(),
  signOut: vi.fn(),
}))
vi.mock('../services/statistics', () => ({ getPersonalStatistics: vi.fn() }))

const profile = { userid: 4, name: 'Casey Example', location: 'Private test location' }
const preferences = { courier_arrival_sms: true, nearby_cart_alerts: false, member_direct_chat_alerts: true }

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
  getCurrentUserSettings.mockResolvedValue(preferences)
  getPersonalStatistics.mockResolvedValue({ user_id: 4, total_contributions: 31, average_contribution: 10.33, average_rating: 4.5 })
  updateCurrentUser.mockResolvedValue(profile)
  updateCurrentUserSettings.mockResolvedValue(preferences)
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
  expect(getCurrentUserSettings).toHaveBeenCalledWith('test-token', expect.any(AbortSignal))
  expect(screen.getByLabelText('Private Location').value).toBe('Private test location')
  expect(screen.getByLabelText('Courier arrival SMS').checked).toBe(true)
  expect(screen.getByLabelText('Nearby carts opened').checked).toBe(false)

  await user.clear(screen.getByLabelText('Full Name'))
  await user.type(screen.getByLabelText('Full Name'), 'Casey Updated')
  await user.click(screen.getByRole('button', { name: 'Save Profile' }))

  expect(updateCurrentUser).toHaveBeenCalledWith('test-token', {
    name: 'Casey Updated',
    location: 'Private test location',
  })
  expect(await screen.findByText('Profile changes saved.')).toBeTruthy()
})

test('saves the three loaded notification preferences and reports success', async () => {
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account & Settings' })
  await user.click(screen.getByLabelText('Nearby carts opened'))
  await user.click(screen.getByRole('button', { name: 'Save Preferences' }))
  expect(updateCurrentUserSettings).toHaveBeenCalledWith('test-token', {
    courier_arrival_sms: true,
    nearby_cart_alerts: true,
    member_direct_chat_alerts: true,
  })
  expect(await screen.findByText('Notification preferences saved.')).toBeTruthy()
})

test('reports preference save failures without losing the current choices', async () => {
  updateCurrentUserSettings.mockRejectedValue(new Error('Settings unavailable'))
  const user = userEvent.setup()
  renderSettings()
  await screen.findByRole('heading', { name: 'Account & Settings' })
  await user.click(screen.getByLabelText('Nearby carts opened'))
  await user.click(screen.getByRole('button', { name: 'Save Preferences' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Settings unavailable')
  expect(screen.getByLabelText('Nearby carts opened').checked).toBe(true)
})

test('loads actual self-only statistics and labels contribution data accurately', async () => {
  renderSettings()
  await screen.findByRole('heading', { name: 'Account & Settings' })
  expect(getPersonalStatistics).toHaveBeenCalledWith('test-token', 4, expect.any(AbortSignal))
  expect(screen.getByText('Total contributions')).toBeTruthy()
  expect(screen.getByText('$31.00')).toBeTruthy()
  expect(screen.getByText(/not verified spending or savings/)).toBeTruthy()
  expect(screen.queryByText('Member since October 2023')).toBeNull()
})

test('keeps Settings usable when personal statistics are unavailable', async () => {
  getPersonalStatistics.mockRejectedValue(new Error('Unavailable'))
  renderSettings()
  await screen.findByRole('heading', { name: 'Account & Settings' })
  expect(await screen.findByText('Your personal activity summary is not available right now.')).toBeTruthy()
  expect(screen.getByLabelText('Private Location').value).toBe('Private test location')
})

test('does not crash when the statistics service reports a malformed successful response as unavailable', async () => {
  getPersonalStatistics.mockResolvedValue(null)
  renderSettings()
  await screen.findByRole('heading', { name: 'Account & Settings' })
  expect(await screen.findByText('Your personal activity summary is not available right now.')).toBeTruthy()
  expect(screen.getByLabelText('Private Location').value).toBe('Private test location')
  expect(screen.queryByText('$NaN')).toBeNull()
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
  expect(screen.getByText(/Email-change verification is still being verified/)).toBeTruthy()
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
