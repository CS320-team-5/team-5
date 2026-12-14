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

  expect(screen.getByRole('link', { name: 'How it works' }).getAttribute('href')).toBe('#how-it-works')
  expect(screen.getByRole('link', { name: 'Log In' }).getAttribute('href')).toBe('/login')
  expect(screen.getByRole('link', { name: 'Sign Up' }).getAttribute('href')).toBe('/signup')
  await user.click(screen.getByRole('link', { name: /browse carts/i }))
  expect(window.location.pathname).toBe('/dashboard')
  expect(screen.getByText('Active Community Carts')).toBeTruthy()

  await user.click(screen.getByLabelText('Co-Cart home'))
  expect(window.location.pathname).toBe('/')
  expect(screen.getByText('Meet the delivery minimum, together.')).toBeTruthy()
})

test.each(['/', '/settings', '/messages'])('signed-in logo on %s opens the dashboard', async path => {
  setSession(session)
  vi.stubGlobal('fetch', async url => Response.json(
    url === '/api/user/me' ? { userid: 1, name: 'Test User' } : [],
  ))
  renderApp(path)

  await userEvent.click(screen.getByRole('link', { name: /co-?cart home/i }))
  expect(window.location.pathname).toBe('/dashboard')
  await userEvent.click(screen.getByRole('button', { name: 'Test User' }));

  const settingsButton = await screen.findByRole('link', { name: 'Settings' });

  expect(settingsButton.getAttribute('href')).toBe('/settings')
  expect(settingsButton.textContent).toContain('Settings')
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
  ['/dashboard', 'Active Community Carts'],
  ['/messages', 'Log In'],
  ['/create', 'Log In'],
  ['/settings', 'Log In'],
  ['/signup', 'Create Account'],
])('loading %s directly shows the right page', (url, expected) => {
  renderApp(url)
  expect(screen.getByRole('heading', { name: expected })).toBeTruthy()
})

test('email callback sends a confirmed session to its saved internal route', async () => {
  setSession(session)
  renderApp('/auth/callback?returnTo=%2Fdashboard')
  expect(await screen.findByText('Active Community Carts')).toBeTruthy()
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
  expect(screen.getByRole('button', { name: 'Create Cart' })).toBeTruthy()
})

test('dashboard messages link opens cart conversation selection', async () => {
  setSession(session)
  const user = userEvent.setup()
  renderApp('/dashboard')
  await user.click(screen.getByRole('link', { name: 'My Carts' }))
  expect(window.location.pathname).toBe('/messages')
  expect(screen.getByRole('heading', { name: 'My Carts' })).toBeTruthy()
})

test('a cart participant can confirm their own payment', async () => {
  const user = userEvent.setup()
  setSession(session)

  const contribution = { cartid: 3, userid: 2, amountcontributed: '15.50', paymentconfirmed: false }
  const paymentUrl = '/api/cart/3/participants/me/payment'
  const responses = {
    '/api/user/me': { userid: 2, name: 'Riley' },
    '/api/user/1': { userid: 1, name: 'Alex' },
    '/api/message/carts': [{ cartid: 3, owneruserid: 1, status: 'Active', deadline: '2099-12-31T23:59:00Z', currentamount: '35.50', minimumamount: '50.00' }],
    '/api/message/cart/3': [],
    '/api/cart/3/participants': [
      { ...contribution, userid: 1, amountcontributed: '20.00' },
      contribution,
    ],
    [paymentUrl]: { ...contribution, paymentconfirmed: true },
  }
  const mockFetch = vi.fn(async url => Response.json(responses[url]))
  vi.stubGlobal('fetch', mockFetch)
  renderApp('/messages/3?view=details')

  const confirm = await screen.findByRole('button', { name: 'Confirm Payment' })
  expect(confirm.closest('li').textContent).toContain('Riley (You)')
  expect(screen.getAllByText('Pending')).toHaveLength(2)
  expect(screen.getByText('$35.50')).toBeTruthy()
  expect(screen.queryByText('$20.00')).toBeNull()

  await user.click(confirm)
  expect(await screen.findByText('Paid')).toBeTruthy()
  expect(screen.getByText('Pending')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Confirm Payment' })).toBeNull()
  expect(screen.getByText('$35.50')).toBeTruthy()
  expect(mockFetch).toHaveBeenCalledWith(paymentUrl, {
    method: 'PUT', headers: { Authorization: `Bearer ${session.access_token}` },
  })
})
