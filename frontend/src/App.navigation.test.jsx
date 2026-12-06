// @vitest-environment jsdom
import { render, screen, cleanup, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BrowserRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from './App.jsx'
import { AuthProvider } from './auth/AuthContext.jsx'
import { supabase } from './lib/supabase'

vi.mock('./lib/supabase', () => ({
  supabase: { auth: { getSession: vi.fn(), getUser: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn(),},},
}))

const session = { access_token: 'test-access-token' }
const subscription = { data: { subscription: { unsubscribe() {} } } }

function setSession(currentSession) {
  supabase.auth.getSession.mockResolvedValue({ data: { session: currentSession }, error: null })
  supabase.auth.onAuthStateChange.mockImplementation(callback => {
    callback('INITIAL_SESSION', currentSession)
    return subscription
  })
}

beforeEach(() => {
  setSession(null)
  supabase.auth.getUser.mockResolvedValue({
    data: { user: null },
    error: null,
  })
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

function renderApp(path = '/') {
  window.history.replaceState(null, '', path)
  return render(
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  )
}

test('clicking nav links changes the page', async () => {
  const user = userEvent.setup()
  renderApp()

  await user.click(screen.getByRole('link', { name: /browse carts/i }))
  expect(window.location.pathname).toBe('/dashboard')
  expect(screen.getByRole('heading', { name: 'Find your next group order' })).toBeTruthy()

  await user.click(screen.getByLabelText('Co-Cart home'))
  expect(window.location.pathname).toBe('/')
  expect(screen.getByText('Meet the delivery minimum, together.')).toBeTruthy()
})

test.each(['/settings', '/messages'])('signed-in logo on %s opens the dashboard', async path => {
  setSession(session)
  vi.stubGlobal('fetch', async url => Response.json(
    url === '/api/user/me' ? { userid: 1, name: 'Test User' } : [],
  ))
  renderApp(path)

  await userEvent.click(screen.getByRole('link', { name: /co-?cart home/i }))
  expect(window.location.pathname).toBe('/dashboard')
  expect(supabase.auth.signOut).not.toHaveBeenCalled()
})

test('logo waits for the session on first click', async () => {
  setSession(session)
  renderApp('/settings')

  await userEvent.click(screen.getByLabelText('Co-Cart home'))
  expect(window.location.pathname).toBe('/dashboard')
})

test('back button goes to the previous page', async () => {
  const user = userEvent.setup()
  renderApp()

  await user.click(screen.getByRole('link', { name: /browse carts/i }))
  expect(window.location.pathname).toBe('/dashboard')

  act(() => window.history.back())
  await waitFor(() => expect(window.location.pathname).toBe('/'))
  expect(screen.getByText('Meet the delivery minimum, together.')).toBeTruthy()
})

test.each([
  ['/dashboard', 'Find your next group order'],
  ['/messages', 'Log In'],
  ['/create', 'Log In'],
  ['/settings', 'Log In'],
  ['/signup', 'Create Account'],
  ['/forgot-password', 'Reset your password'],
])('loading %s directly shows the right page', (url, expected) => {
  renderApp(url)
  expect(screen.getByRole('heading', { name: expected })).toBeTruthy()
})

test('recovery callback opens the protected password reset page with the recovery session', async () => {
  setSession(session)
  renderApp('/auth/callback?type=recovery')
  await waitFor(() => expect(window.location.pathname).toBe('/reset-password'))
  expect(await screen.findByRole('heading', { name: 'Choose a new password' })).toBeTruthy()
})

test('email callback sends a confirmed session to its saved internal route', async () => {
  setSession(session)
  renderApp('/auth/callback?returnTo=%2Fdashboard')
  expect(await screen.findByRole('heading', { name: 'Find your next group order' })).toBeTruthy()
  expect(window.location.pathname).toBe('/dashboard')
})

test('email callback shows a recovery path for an expired link', () => {
  renderApp('/auth/callback?error=access_denied&returnTo=%2Fmessages')
  expect(screen.getByRole('alert').textContent).toContain('expired or already been used')
  expect(screen.getByRole('link', { name: 'Return to Sign Up' })).toBeTruthy()
})

test('email callback reads Supabase errors from the URL fragment', () => {
  renderApp('/auth/callback?returnTo=%2Fmessages#access_token=&error_code=otp_expired')
  expect(screen.getByRole('alert').textContent).toContain('expired or already been used')
})

test('signed-in users can open protected pages directly', () => {
  setSession(session)
  renderApp('/create')
  expect(screen.getByRole('heading', { name: 'Start a Cart' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Check for matching carts' })).toBeTruthy()
})

test('dashboard messages link opens cart conversation selection', async () => {
  const user = userEvent.setup()
  renderApp('/dashboard')
  await user.click(screen.getByRole('link', { name: 'My Carts' }))
  expect(window.location.pathname).toBe('/login')
  expect(screen.getByRole('heading', { name: 'Log In' })).toBeTruthy()
})

test('a cart participant can confirm their own payment', async () => {
  const user = userEvent.setup()
  setSession(session)

  const contribution = { cartid: 3, userid: 2, status: 'Active', amountcontributed: '15.50', paymentconfirmed: false }
  const paymentUrl = '/api/cart/3/participants/me/payment'
  const responses = {
    '/api/user/me': { userid: 2, name: 'Riley' },
    '/api/user/1': { userid: 1, name: 'Alex' },
    '/api/cart/mine': [{
      cart: { cartid: 3, owneruserid: 1, status: 'Active', deadline: '2099-12-31T23:59:00Z', currentamount: '35.50', minimumamount: '50.00' },
      relationship: 'participant',
      my_participation: contribution,
    }],
    '/api/message/cart/3?limit=50': { items: [], next_cursor: null },
    '/api/cart/3/participants': [
      { ...contribution, userid: 1, amountcontributed: '20.00' },
      contribution,
    ],
    [paymentUrl]: { ...contribution, paymentconfirmed: true },
  }
  const mockFetch = vi.fn(async url => {
    const key = Object.hasOwn(responses, url) ? url : Object.keys(responses).find(candidate => url.startsWith(candidate))
    return Response.json(responses[key])
  })
  vi.stubGlobal('fetch', mockFetch)
  renderApp('/messages/3')

  const confirm = await screen.findByRole('button', { name: 'Confirm Payment' })
  expect(confirm.closest('li').textContent).toContain('Riley (You)')
  expect(screen.getAllByText('Payment not confirmed')).toHaveLength(2)
  expect(screen.queryByText(/\$(15\.50|20\.00)/)).toBeNull()

  await user.click(confirm)
  expect(await screen.findByText('Payment confirmed')).toBeTruthy()
  expect(screen.getByText('Payment not confirmed')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Confirm Payment' })).toBeNull()
  expect(screen.getByText('$35.50')).toBeTruthy()
  expect(mockFetch).toHaveBeenCalledWith(paymentUrl, {
    method: 'PUT', headers: { Authorization: `Bearer ${session.access_token}` },
  })
})
