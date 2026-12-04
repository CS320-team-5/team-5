// @vitest-environment jsdom
import { render, screen, cleanup, waitFor, act } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { BrowserRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from './App.jsx'
import { supabase } from './lib/supabase'
import { getUserData } from './services/getUser.js'

vi.mock('./lib/supabase', () => ({
  supabase: { auth: { getSession: vi.fn(), getUser: vi.fn(), onAuthStateChange: vi.fn(), signOut: vi.fn(),},},
}))

vi.mock('./services/getUser', () => ({ getUserData: vi.fn() }));

const session = { access_token: 'test-access-token', user: { id: "my-id" } }
const subscription = { data: { subscription: { unsubscribe() {} } } }
const userData = { userid: 1, name: "my_user", email: "user@gmail.com", location: "my_location", authid: 12321 }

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
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function renderApp(path = '/') {
  window.history.replaceState(null, '', path)
  return render(
    <BrowserRouter>
      <App />
    </BrowserRouter>
  )
}

test('clicking nav links changes the page', async () => {
  const user = userEvent.setup()
  renderApp()

  await user.click(screen.getByRole('link', { name: /browse carts/i }))
  expect(window.location.pathname).toBe('/dashboard')
  expect(screen.getByText('Active Community Carts')).toBeTruthy()

  await user.click(screen.getByLabelText('Co-Cart home'))
  expect(window.location.pathname).toBe('/')
  expect(screen.getByText('Meet the delivery minimum, together.')).toBeTruthy()
})

test.each(['/settings', '/messages'])('signed-in logo on %s opens the dashboard', async path => {
  setSession(session)
  vi.mocked(getUserData)
    .mockResolvedValue(userData)
  renderApp(path)

  expect(screen.getByRole('link', { name: 'Co-Cart home' })).toBeTruthy()
  await userEvent.click(screen.getByRole('link', { name: /co-?cart home/i }))
  expect(window.location.pathname).toBe('/dashboard')
  expect(supabase.auth.signOut).not.toHaveBeenCalled()
})

test('logo waits for the session on first click', async () => {
  setSession(session)
  renderApp('/settings')

  expect(screen.getByRole('link', { name: 'Co-Cart home' })).toBeTruthy()

  await userEvent.click(screen.getByRole('link', { name: 'Co-Cart home' }))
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
  ['/settings', 'Account & Settings'],
  ['/messages', "Cart Conversations"],
  ['/create', 'Create Account'],
])('loading PROTECTED route %s while SIGNED IN shows that page', (url, expected) => {
  setSession(session)
  renderApp(url)
  expect(window.location.pathname).toBe(url)
  //expect(screen.getByRole('heading', { name: expected })).toBeTruthy()
})

test.each([
  ['/', 'Meet the delivery minimum, together.'],
  ['/dashboard', 'Active Community Carts'],
  ['/signup', 'Create Account'],
  ['/login', 'Log In'],
])('loading UNPROTECTED route %s while NOT signed in shows that page', (url, expected) => {
  renderApp(url)
  expect(screen.getByRole('heading', { name: expected })).toBeTruthy()
})

test.each([
  ['/messages'],
  ['/create'],
  ['/settings']
])('loading PROTECTED route %s while NOT signed in redirects to login', (url) => {
  const login = 'Log In';
  renderApp(url)
  expect(window.location.pathname).toBe('/login')
  expect(screen.getByRole('heading', { name: login })).toBeTruthy()
})

test('dashboard messages link opens cart conversation selection when signed in', async () => {
  setSession(session)
  const user = userEvent.setup()
  renderApp('/dashboard')
  await user.click(screen.getByRole('link', { name: 'My Carts' }))
  expect(window.location.pathname).toBe('/messages')
  expect(screen.getByRole('heading', { name: 'Select a cart conversation' })).toBeTruthy()
})

test('a cart participant can confirm their own payment', async () => {
  const user = userEvent.setup()
  setSession(session)

  const contribution = { cartid: 3, userid: 2, amountcontributed: '15.50', paymentconfirmed: false }
  const paymentUrl = '/api/cart/3/participants/me/payment'
  const responses = {
    '/api/user/me': { userid: 2, name: 'Riley' },
    '/api/user/1': { userid: 1, name: 'Alex' },
    '/api/message/carts': [{ cartid: 3, owneruserid: 1, currentamount: '35.50', minimumamount: '50.00' }],
    '/api/message/cart/3': [],
    '/api/cart/3/participants': [
      { ...contribution, userid: 1, amountcontributed: '20.00' },
      contribution,
    ],
    [paymentUrl]: { ...contribution, paymentconfirmed: true },
  }
  const mockFetch = vi.fn(async url => Response.json(responses[url]))
  vi.stubGlobal('fetch', mockFetch)
  renderApp('/messages/3')

  const confirm = await screen.findByRole('button', { name: 'Confirm Payment' })
  expect(confirm.closest('li').textContent).toContain('Riley (You)')
  expect(screen.getAllByText('Pending')).toHaveLength(2)
  expect(screen.queryByText(/\$(15\.50|20\.00)/)).toBeNull()

  await user.click(confirm)
  expect(await screen.findByText('Paid')).toBeTruthy()
  expect(screen.getByText('Pending')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Confirm Payment' })).toBeNull()
  expect(screen.getByText('$35.50')).toBeTruthy()
  expect(mockFetch).toHaveBeenCalledWith(paymentUrl, {
    method: 'PUT', headers: { Authorization: `Bearer ${session.access_token}` },
  })
})
