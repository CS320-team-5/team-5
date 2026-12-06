// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import AuthCallbackPage from './AuthCallbackPage'

const authState = { session: { access_token: 'session' }, status: 'ready' }
vi.mock('./AuthContext', () => ({ useAuth: () => authState }))

function Destination() {
  const location = useLocation()
  return <p>Reached {location.pathname}</p>
}

function renderCallback(entry) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/dashboard" element={<Destination />} />
        <Route path="/reset-password" element={<Destination />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  authState.session = { access_token: 'session' }
  authState.status = 'ready'
})
afterEach(cleanup)

test('keeps signup verification returnTo behavior', async () => {
  renderCallback('/auth/callback?returnTo=%2Fdashboard#type=signup&access_token=token')
  expect(await screen.findByText('Reached /dashboard')).toBeTruthy()
})

test('sends a verified recovery session to password reset', async () => {
  renderCallback('/auth/callback?returnTo=%2Freset-password#type=recovery&access_token=token')
  expect(await screen.findByText('Reached /reset-password')).toBeTruthy()
})

test('reports email-change verification errors without treating them as signup failures', () => {
  renderCallback('/auth/callback?error=access_denied&error_code=otp_expired&type=email_change')
  expect(screen.getByRole('alert').textContent).toContain('Email change verification is still an outstanding integration issue')
  expect(screen.getByRole('link', { name: 'Return to Settings' }).getAttribute('href')).toBe('/settings')
})
