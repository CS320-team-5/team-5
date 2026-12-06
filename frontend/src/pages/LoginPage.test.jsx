// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import LoginPage from './LoginPage'
import { supabase } from '../lib/supabase'

vi.mock('../lib/supabase', () => ({
  supabase: { auth: { signInWithPassword: vi.fn() } },
}))

function TestDashboard() {
  const location = useLocation()
  return <p>Dashboard {location.search}{location.hash}</p>
}

function renderLogin(initialEntry = '/login') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={<TestDashboard />} />
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

test('returns to the full safe destination after successful login', async () => {
  supabase.auth.signInWithPassword.mockResolvedValue({
    data: { session: { access_token: 'token' } },
    error: null,
  })
  const user = userEvent.setup()
  renderLogin({
    pathname: '/login',
    state: { from: { pathname: '/dashboard', search: '?view=active', hash: '#carts' } },
  })

  await user.type(screen.getByLabelText('Email Address'), 'person@example.com')
  await user.type(screen.getByLabelText('Password'), 'password')
  await user.click(screen.getByRole('button', { name: 'Log In' }))

  expect(await screen.findByText('Dashboard ?view=active#carts')).toBeTruthy()
  expect(supabase.auth.signInWithPassword).toHaveBeenCalledWith({
    email: 'person@example.com',
    password: 'password',
  })
})

test('shows a clear sign-in error', async () => {
  supabase.auth.signInWithPassword.mockResolvedValue({
    data: { session: null },
    error: Object.assign(new Error('Invalid login credentials'), { code: 'invalid_credentials' }),
  })
  const user = userEvent.setup()
  renderLogin()
  await user.type(screen.getByLabelText('Email Address'), 'person@example.com')
  await user.type(screen.getByLabelText('Password'), 'wrong-password')
  await user.click(screen.getByRole('button', { name: 'Log In' }))

  expect((await screen.findByRole('alert')).textContent).toContain('Email or password is incorrect.')
})

test('native required validation prevents empty login requests', async () => {
  const user = userEvent.setup()
  renderLogin()
  await user.click(screen.getByRole('button', { name: 'Log In' }))
  expect(supabase.auth.signInWithPassword).not.toHaveBeenCalled()
})

test('provides a password recovery route without changing the login destination', () => {
  renderLogin({ pathname: '/login', state: { from: '/messages/14' } })
  const recoveryLink = screen.getByRole('link', { name: 'Forgot your password?' })
  expect(recoveryLink.getAttribute('href')).toBe('/forgot-password')
})
