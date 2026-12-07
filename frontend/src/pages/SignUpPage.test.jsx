// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import SignUpPage from './SignUpPage'
import { resendSignupConfirmation, signUp } from '../services/auth'

vi.mock('../services/auth', () => ({
  authErrorMessage: vi.fn(() => 'Could not create the account. Check your details and try again.'),
  resendSignupConfirmation: vi.fn(),
  signUp: vi.fn(),
}))

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubGlobal('alert', vi.fn())
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('sends trimmed profile metadata and shows email confirmation state', async () => {
  signUp.mockResolvedValue({ user: { id: 'auth-user-id' }, session: null })
  const user = userEvent.setup()
  render(<MemoryRouter><SignUpPage /></MemoryRouter>)

  await user.type(screen.getByPlaceholderText('e.g. Maya Lin'), '  Maya Lin  ')
  await user.type(screen.getByPlaceholderText('you@example.com'), 'maya@example.com')
  await user.type(screen.getByPlaceholderText('e.g. 75 Montague St or 11201'), '  11201  ')
  await user.type(screen.getByPlaceholderText('8+ characters'), 'secure-password')
  await user.type(screen.getByPlaceholderText('Re-enter your password'), 'secure-password')
  await user.click(screen.getByRole('button', { name: /create account/i }))

  const [email, password, metadata, callbackUrl] = signUp.mock.calls[0]
  expect([email, password, metadata]).toEqual([
    'maya@example.com',
    'secure-password',
    { name: 'Maya Lin', location: '11201' },
  ])
  expect(new URL(callbackUrl).pathname).toBe('/auth/callback')
  expect(new URL(callbackUrl).searchParams.get('returnTo')).toBe('/dashboard')
  expect(await screen.findByText('Check your email')).toBeTruthy()
  expect(globalThis.alert).not.toHaveBeenCalled()
})

test('sends a null location when the optional field is blank', async () => {
  signUp.mockResolvedValue({ user: { id: 'auth-user-id' }, session: null })
  const user = userEvent.setup()
  render(<MemoryRouter><SignUpPage /></MemoryRouter>)

  await user.type(screen.getByPlaceholderText('e.g. Maya Lin'), 'Maya Lin')
  await user.type(screen.getByPlaceholderText('you@example.com'), 'maya@example.com')
  await user.type(screen.getByPlaceholderText('8+ characters'), 'secure-password')
  await user.type(screen.getByPlaceholderText('Re-enter your password'), 'secure-password')
  await user.click(screen.getByRole('button', { name: /create account/i }))

  expect(signUp.mock.calls[0][2]).toEqual({ name: 'Maya Lin', location: null })
})

test('allows the user to resend a confirmation email', async () => {
  signUp.mockResolvedValue({ user: { id: 'auth-user-id' }, session: null })
  resendSignupConfirmation.mockResolvedValue(undefined)
  const user = userEvent.setup()
  render(<MemoryRouter><SignUpPage /></MemoryRouter>)
  await user.type(screen.getByPlaceholderText('you@example.com'), 'maya@example.com')
  await user.type(screen.getByPlaceholderText('8+ characters'), 'secure-password')
  await user.type(screen.getByPlaceholderText('Re-enter your password'), 'secure-password')
  await user.click(screen.getByRole('button', { name: /create account/i }))
  await user.click(await screen.findByRole('button', { name: 'Resend verification email' }))

  expect(resendSignupConfirmation).toHaveBeenCalledWith(
    'maya@example.com',
    expect.stringContaining('/auth/callback'),
  )
  expect(await screen.findByText('A new verification email was sent.')).toBeTruthy()
})

test('inline validation prevents an empty signup request', async () => {
  const user = userEvent.setup()
  render(<MemoryRouter><SignUpPage /></MemoryRouter>)
  await user.click(screen.getByRole('button', { name: /create account/i }))
  expect(signUp).not.toHaveBeenCalled()
})
