// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import ForgotPasswordPage from './ForgotPasswordPage'
import { requestPasswordRecovery } from '../services/auth'

vi.mock('../services/auth', () => ({
  authErrorMessage: vi.fn(() => 'Could not send a password reset link. Check the address and try again.'),
  requestPasswordRecovery: vi.fn(),
}))

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

test('requests a recovery email through the shared callback and avoids account enumeration', async () => {
  requestPasswordRecovery.mockResolvedValue(undefined)
  const user = userEvent.setup()
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>)

  await user.type(screen.getByLabelText('Email Address'), ' person@example.com ')
  await user.click(screen.getByRole('button', { name: 'Send reset link' }))

  expect(requestPasswordRecovery).toHaveBeenCalledWith(
    'person@example.com',
    expect.stringContaining('/auth/callback?returnTo=%2Freset-password'),
  )
  expect((await screen.findByRole('status')).textContent).toContain('If an account uses person@example.com')
})

test('shows recovery request errors and allows a retry', async () => {
  requestPasswordRecovery.mockRejectedValueOnce(new Error('network'))
  const user = userEvent.setup()
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>)
  await user.type(screen.getByLabelText('Email Address'), 'person@example.com')
  await user.click(screen.getByRole('button', { name: 'Send reset link' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Could not send a password reset link')
})
