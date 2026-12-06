// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent, act, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router'
import { beforeEach, afterEach, test, expect, vi } from 'vitest'
import MessagingPage from './MessagingPage'
import * as api from '../services/message'

vi.mock('../services/message', () => ({
  confirmCartPayment: vi.fn(),
  deleteMyCart: vi.fn(),
  deleteCartMessage: vi.fn(),
  getMyProfile: vi.fn(),
  getMyMessageCarts: vi.fn(),
  getCartMembers: vi.fn(),
  getCartMessages: vi.fn(),
  getPublicUser: vi.fn(),
  joinMyCart: vi.fn(),
  leaveMyCart: vi.fn(),
  sendCartMessage: vi.fn(),
  updateCartMessage: vi.fn(),
  updateMyCartStatus: vi.fn(),
  updateMyContribution: vi.fn(),
}))

vi.mock('../components/AppHomeLink', () => ({
  default: () => <a href="/">Home</a>,
}))

const cart = {
  cartid: 10,
  owneruserid: 7,
  status: 'Active',
  deadline: '2099-12-31T23:59:00Z',
  minimumamount: '25.00',
  currentamount: '5.00',
}

const participant = {
  cartid: 10,
  userid: 7,
  status: 'Active',
  amountcontributed: '5.00',
  paymentconfirmed: false,
}

const member = (cartRow, participantRow = participant) => ({
  cart: cartRow,
  relationship: cartRow.owneruserid === 7 ? 'owner' : 'participant',
  my_participation: { ...participantRow, cartid: cartRow.cartid },
})

beforeEach(() => {
  vi.resetAllMocks()
  api.getMyProfile.mockResolvedValue({ userid: 7, name: 'Test User' })
  api.getMyMessageCarts.mockResolvedValue([member(cart)])
  api.getCartMembers.mockResolvedValue([participant])
  api.getCartMessages.mockResolvedValue([])
})

afterEach(() => { cleanup(); vi.useRealTimers() })

async function saveSixDollars() {
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes>
        <Route path="/messages/:cartId" element={<MessagingPage />} />
      </Routes>
    </MemoryRouter>
  )
  const user = userEvent.setup()
  const input = await screen.findByLabelText('Your contribution')
  fireEvent.change(input, { target: { value: '6.00' } })
  await user.click(
    screen.getByRole('button', { name: 'Save contribution' })
  )
}

test('saves the contribution and updates the total', async () => {
  api.updateMyContribution.mockResolvedValue({...participant, amountcontributed: '6.00',})
  api.getMyMessageCarts
    .mockResolvedValue([member({ ...cart, currentamount: '6.00' }, { ...participant, amountcontributed: '6.00' })])
    .mockResolvedValueOnce([member(cart)])
  await saveSixDollars()
  expect(await screen.findByText('$6.00')).toBeTruthy()
  expect(api.updateMyContribution).toHaveBeenCalledWith(10, '6.00')
})

test('shows an error when saving fails', async () => {
  api.updateMyContribution.mockRejectedValue(new Error('Save failed'))
  await saveSixDollars()
  expect(await screen.findByText('Save failed')).toBeTruthy()
  expect(screen.getByText('$5.00')).toBeTruthy()
})

test('removes server-deleted messages while retaining failed optimistic messages', async () => {
  api.getCartMessages
    .mockResolvedValueOnce([{ messageid: 1, cartid: 10, userid: 8, messagetext: 'Server message', timestamp: '2026-01-01T00:00:00Z' }])
    .mockResolvedValue([])
  api.sendCartMessage.mockRejectedValue(new Error('Offline'))
  vi.useFakeTimers()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  const input = screen.getByRole('textbox', { name: 'Message' })
  fireEvent.change(input, { target: { value: 'Keep this failed send' } })
  fireEvent.click(screen.getByRole('button', { name: /send/i }))
  await act(async () => { await Promise.resolve(); await Promise.resolve() })
  expect(screen.getByText('Not sent: Offline')).toBeTruthy()
  await act(async () => {
    vi.advanceTimersByTime(5000)
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  })
  expect(screen.queryByText('Server message')).toBeNull()
  expect(screen.getByText('Keep this failed send')).toBeTruthy()
  expect(screen.getByText('Not sent: Offline')).toBeTruthy()
})

test('keeps contribution feedback with the cart that started the save', async () => {
  const otherCart = { ...cart, cartid: 11, owneruserid: 7 }
  const otherParticipant = { ...participant, cartid: 11 }
  api.getMyMessageCarts.mockResolvedValue([member(cart), member(otherCart, { ...participant, cartid: 11 })])
  api.getCartMembers.mockImplementation(id => Promise.resolve([
    id === 11 ? otherParticipant : participant,
  ]))
  let finishSave
  api.updateMyContribution.mockReturnValue(new Promise(resolve => { finishSave = resolve }))
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  fireEvent.change(await screen.findByLabelText('Your contribution'), { target: { value: '6.00' } })
  await user.click(screen.getByRole('button', { name: 'Save contribution' }))
  await user.click(await screen.findByRole('button', { name: /Cart #11/ }))
  expect(screen.getByRole('button', { name: 'Save contribution' }).textContent).toContain('Save contribution')
  expect(screen.getByRole('button', { name: 'Save contribution' }).disabled).toBe(false)
  await act(async () => finishSave({ ...participant, amountcontributed: '6.00' }))
  await user.click(screen.getByRole('button', { name: /Cart #10/ }))
  expect(await screen.findByText('Contribution saved.')).toBeTruthy()
})

test('does not auto-scroll for a refresh that only updates an existing message', async () => {
  api.getCartMessages
    .mockResolvedValueOnce([{ messageid: 1, cartid: 10, userid: 8, messagetext: 'Original text', timestamp: '2026-01-01T00:00:00Z' }])
    .mockResolvedValue([{ messageid: 1, cartid: 10, userid: 8, messagetext: 'Edited text', timestamp: '2026-01-01T00:00:00Z' }])
  vi.useFakeTimers()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  const log = screen.getByRole('log')
  let scrollTop = 0
  const setScrollTop = vi.fn(value => { scrollTop = value })
  Object.defineProperty(log, 'scrollTop', { configurable: true, get: () => scrollTop, set: setScrollTop })
  setScrollTop.mockClear()
  fireEvent.scroll(log)
  await act(async () => {
    vi.advanceTimersByTime(5000)
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  })
  expect(screen.getByText('Edited text')).toBeTruthy()
  expect(setScrollTop).not.toHaveBeenCalled()
})

test('refreshes the cart list periodically', async () => {
  vi.useFakeTimers()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  expect(api.getMyMessageCarts).toHaveBeenCalledTimes(1)
  await act(async () => {
    vi.advanceTimersByTime(15000)
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  })
  expect(api.getMyMessageCarts).toHaveBeenCalledTimes(2)
})

test('keeps the submitted and newly typed drafts with their cart after a deferred send', async () => {
  const otherCart = { ...cart, cartid: 11, owneruserid: 7 }
  api.getMyMessageCarts.mockResolvedValue([member(cart), member(otherCart, { ...participant, cartid: 11 })])
  api.getCartMembers.mockImplementation(id => Promise.resolve([
    { ...participant, cartid: id },
  ]))
  let finishSend
  api.sendCartMessage.mockReturnValue(new Promise(resolve => { finishSend = resolve }))
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )

  const input = await screen.findByRole('textbox', { name: 'Message' })
  await user.type(input, 'submitted message')
  await user.click(screen.getByRole('button', { name: /send/i }))
  expect(input.value).toBe('')
  expect(screen.getByText('submitted message')).toBeTruthy()

  await user.type(input, 'new draft')
  await user.click(await screen.findByRole('button', { name: /Cart #11/ }))
  expect(await screen.findByRole('heading', { name: 'Cart #11 Group Chat' })).toBeTruthy()
  expect(screen.queryByText('submitted message')).toBeNull()

  await act(async () => finishSend({
    messageid: 91,
    cartid: 10,
    userid: 7,
    messagetext: 'submitted message',
    timestamp: '2026-01-01T00:00:00Z',
  }))
  expect(screen.queryByText('submitted message')).toBeNull()

  await user.click(screen.getByRole('button', { name: /Cart #10/ }))
  expect(await screen.findByText('submitted message')).toBeTruthy()
  expect(screen.getByRole('textbox', { name: 'Message' }).value).toBe('new draft')
})

test('does not overlap slow message polls and accepts the next completed refresh', async () => {
  let finishFirstPoll
  api.getCartMessages
    .mockReturnValueOnce(new Promise(resolve => { finishFirstPoll = resolve }))
    .mockResolvedValueOnce([{ messageid: 2, cartid: 10, userid: 8, messagetext: 'Next poll result', timestamp: '2026-01-01T00:00:02Z' }])
  vi.useFakeTimers()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  expect(api.getCartMessages).toHaveBeenCalledTimes(1)

  await act(async () => {
    vi.advanceTimersByTime(11000)
    await Promise.resolve()
  })
  expect(api.getCartMessages).toHaveBeenCalledTimes(1)

  await act(async () => finishFirstPoll([
    { messageid: 1, cartid: 10, userid: 8, messagetext: 'Slow poll result', timestamp: '2026-01-01T00:00:01Z' },
  ]))
  expect(screen.getByText('Slow poll result')).toBeTruthy()

  await act(async () => {
    vi.advanceTimersByTime(5000)
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  })
  expect(api.getCartMessages).toHaveBeenCalledTimes(2)
  expect(screen.getByText('Next poll result')).toBeTruthy()
})

test('a participant refresh started before a contribution save cannot overwrite its response', async () => {
  const staleParticipant = { ...participant, paymentconfirmed: true }
  let finishStaleRefresh
  api.getCartMembers
    .mockResolvedValueOnce([staleParticipant])
    .mockReturnValueOnce(new Promise(resolve => { finishStaleRefresh = resolve }))
  api.updateMyContribution.mockResolvedValue({
    ...participant,
    amountcontributed: '6.00',
    paymentconfirmed: false,
  })
  api.getMyMessageCarts
    .mockResolvedValueOnce([member(cart)])
    .mockResolvedValue([member(
      { ...cart, currentamount: '6.00' },
      { ...participant, amountcontributed: '6.00', paymentconfirmed: false },
    )])
  vi.useFakeTimers()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  await act(async () => {
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    await Promise.resolve(); await Promise.resolve()
  })
  expect(screen.getByText('Payment confirmed')).toBeTruthy()

  await act(async () => {
    vi.advanceTimersByTime(5000)
    await Promise.resolve(); await Promise.resolve()
  })
  expect(api.getCartMembers).toHaveBeenCalledTimes(2)

  fireEvent.change(screen.getByLabelText('Your contribution'), { target: { value: '6.00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save contribution' }))
  await act(async () => {
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    await Promise.resolve(); await Promise.resolve()
  })
  expect(api.updateMyContribution).toHaveBeenCalledWith(10, '6.00')
  vi.useRealTimers()
  await waitFor(() => expect(screen.getByLabelText('Your contribution').value).toBe('6.00'))
  expect(screen.getByRole('button', { name: 'Confirm Payment' })).toBeTruthy()

  await act(async () => finishStaleRefresh([staleParticipant]))
  await waitFor(() => expect(screen.getByLabelText('Your contribution').value).toBe('6.00'))
  expect(screen.getByRole('button', { name: 'Confirm Payment' })).toBeTruthy()
  expect(screen.queryByText('Payment confirmed')).toBeNull()
})

test('a participant refresh started before payment confirmation cannot overwrite its response', async () => {
  const unpaidParticipant = { ...participant, paymentconfirmed: false }
  let finishStaleRefresh
  api.getCartMembers
    .mockResolvedValueOnce([unpaidParticipant])
    .mockReturnValueOnce(new Promise(resolve => { finishStaleRefresh = resolve }))
  api.confirmCartPayment.mockResolvedValue({
    ...participant,
    paymentconfirmed: true,
  })
  vi.useFakeTimers()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  await act(async () => {
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    await Promise.resolve(); await Promise.resolve()
  })
  expect(screen.getByRole('button', { name: 'Confirm Payment' })).toBeTruthy()

  await act(async () => {
    vi.advanceTimersByTime(5000)
    await Promise.resolve(); await Promise.resolve()
  })
  expect(api.getCartMembers).toHaveBeenCalledTimes(2)

  fireEvent.click(screen.getByRole('button', { name: 'Confirm Payment' }))
  await act(async () => {
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
  })
  expect(screen.getByText('Payment confirmed')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Confirm Payment' })).toBeNull()

  await act(async () => finishStaleRefresh([unpaidParticipant]))
  expect(screen.getByText('Payment confirmed')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Confirm Payment' })).toBeNull()
})

test('loads older message pages without replacing the current page or scrolling', async () => {
  const newer = { messageid: 50, cartid: 10, userid: 8, messagetext: 'Newest page', timestamp: '2026-12-02T00:00:00Z' }
  const older = { messageid: 12, cartid: 10, userid: 8, messagetext: 'Earlier page', timestamp: '2026-12-01T00:00:00Z' }
  api.getCartMessages
    .mockResolvedValueOnce({ items: [newer], next_cursor: { timestamp: older.timestamp, messageid: older.messageid } })
    .mockResolvedValueOnce({ items: [older], next_cursor: null })
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  const user = userEvent.setup()
  expect(await screen.findByText('Newest page')).toBeTruthy()
  const log = screen.getByRole('log')
  let scrollTop = 0
  const setScrollTop = vi.fn(value => { scrollTop = value })
  Object.defineProperty(log, 'scrollTop', { configurable: true, get: () => scrollTop, set: setScrollTop })
  setScrollTop.mockClear()
  await user.click(screen.getByRole('button', { name: 'Load earlier messages' }))
  expect(await screen.findByText('Earlier page')).toBeTruthy()
  expect(screen.getByText('Newest page')).toBeTruthy()
  expect(setScrollTop).not.toHaveBeenCalled()
})

test('an inactive owner keeps roster access but does not poll the conversation', async () => {
  api.getMyMessageCarts.mockResolvedValueOnce([{
    cart: { ...cart, status: 'Canceled' },
    relationship: 'owner',
    my_participation: { ...participant, status: 'Inactive' },
  }])
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  expect(await screen.findByText(/only active participants can access its conversation/i)).toBeTruthy()
  expect(await screen.findByText("Who's in this cart")).toBeTruthy()
  expect(api.getCartMembers).toHaveBeenCalledWith(10)
  expect(api.getCartMessages).not.toHaveBeenCalled()
})

test('expired active carts retain completion and cancellation actions', async () => {
  const expired = { ...cart, deadline: '2020-01-01T00:00:00Z' }
  api.getMyMessageCarts
    .mockResolvedValueOnce([member(expired)])
    .mockResolvedValueOnce([member({ ...expired, status: 'Completed' })])
  api.updateMyCartStatus.mockResolvedValue({ ...expired, status: 'Completed' })
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  expect(await screen.findByText('Expired · History')).toBeTruthy()
  expect(screen.getByText(/deadline has passed.*contributions and new members are disabled/i)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Mark completed' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Cancel cart' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Close cart' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Delete cart if eligible' })).toBeNull()
  await userEvent.setup().click(screen.getByRole('button', { name: 'Mark completed' }))
  expect(api.updateMyCartStatus).toHaveBeenCalledWith(10, 'Completed')
})

test('contribution updates and payment confirmation cannot overlap', async () => {
  let finishSave
  api.updateMyContribution.mockReturnValue(new Promise(resolve => { finishSave = resolve }))
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  fireEvent.change(await screen.findByLabelText('Your contribution'), { target: { value: '6.00' } })
  await user.click(screen.getByRole('button', { name: 'Save contribution' }))
  expect(screen.getByRole('button', { name: 'Confirm Payment' }).disabled).toBe(true)
  expect(api.confirmCartPayment).not.toHaveBeenCalled()
  await act(async () => finishSave({ ...participant, amountcontributed: '6.00', paymentconfirmed: false }))
})

test('own persisted messages can be edited and deleted, while others remain read-only', async () => {
  const ownMessage = { messageid: 88, cartid: 10, userid: 7, messagetext: 'My note', timestamp: '2026-12-01T00:00:00Z' }
  const otherMessage = { messageid: 89, cartid: 10, userid: 8, messagetext: 'Their note', timestamp: '2026-12-01T00:00:01Z' }
  api.getCartMessages.mockResolvedValueOnce({ items: [ownMessage, otherMessage], next_cursor: null })
  api.updateCartMessage.mockResolvedValue({ ...ownMessage, messagetext: 'Edited note' })
  api.deleteCartMessage.mockResolvedValue(null)
  vi.stubGlobal('confirm', vi.fn(() => true))
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  expect(await screen.findByText('My note')).toBeTruthy()
  const ownBubble = screen.getByText('My note').closest('.chat-message')
  const otherBubble = screen.getByText('Their note').closest('.chat-message')
  expect(ownBubble.querySelectorAll('button')).toHaveLength(2)
  expect(otherBubble.querySelectorAll('button')).toHaveLength(0)
  await user.click(within(ownBubble).getByRole('button', { name: 'Edit' }))
  await user.clear(screen.getByRole('textbox', { name: 'Edit message' }))
  await user.type(screen.getByRole('textbox', { name: 'Edit message' }), 'Edited note')
  await user.click(within(ownBubble).getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Edited note')).toBeTruthy()
  await user.click(within(ownBubble).getByRole('button', { name: 'Delete' }))
  expect(api.deleteCartMessage).toHaveBeenCalledWith(88)
  expect(screen.queryByText('Edited note')).toBeNull()
})
