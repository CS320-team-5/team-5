// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent, act, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router'
import { beforeEach, afterEach, test, expect, vi } from 'vitest'
import MessagingPage from './MessagingPage'
import * as api from '../services/message'
import { createStoreTag, getStoreTags } from '../services/store'

vi.mock('../services/message', () => ({
  confirmCartPayment: vi.fn(),
  leaveCart: vi.fn(),
  getMyProfile: vi.fn(),
  getMyMessageCarts: vi.fn(),
  getCartMembers: vi.fn(),
  getCartMessages: vi.fn(),
  getPublicUser: vi.fn(),
  sendCartMessage: vi.fn(),
  updateMyContribution: vi.fn(),
  getCartMessagePage: vi.fn(),
  updateCartMessage: vi.fn(),
  deleteCartMessage: vi.fn(),
  updateCartFields: vi.fn(),
  transferCartOwner: vi.fn(),
  kickCartParticipant: vi.fn(),
  cancelCart: vi.fn(),
  deleteCart: vi.fn(),
  updateCartDetails: vi.fn(),
}))

vi.mock('../services/store', () => ({
  createStoreTag: vi.fn(),
  getStoreTags: vi.fn(),
}))

vi.mock('@geoapify/react-geocoder-autocomplete', () => ({
  GeoapifyContext: ({ children }) => <div>{children}</div>,
  GeoapifyGeocoderAutocomplete: ({ onUserInput, placeSelect, placeholder }) => (
    <div>
      <input aria-label="Search pickup location" placeholder={placeholder}
        onChange={event => onUserInput(event.target.value)} />
      <button type="button" onClick={() => placeSelect({ properties: {
        formatted: 'Amherst Center, Amherst, MA', lat: 42.3732, lon: -72.5199,
      } })}>Select suggested place</button>
    </div>
  ),
}))

vi.mock('../components/AppHomeLink', () => ({
  default: () => <a href="/">Home</a>,
}))

const cart = {
  cartid: 10,
  storeid: 3,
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
}

beforeEach(() => {
  vi.resetAllMocks()
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      writable: true,
      value() {
        this.setAttribute('open', '')
      },
    },
    close: {
      configurable: true,
      writable: true,
      value() {
        this.removeAttribute('open')
      },
    },
  })
  api.getMyProfile.mockResolvedValue({ userid: 7, name: 'Test User' })
  api.getMyMessageCarts.mockResolvedValue([cart])
  api.getCartMembers.mockResolvedValue([participant])
  api.getCartMessages.mockResolvedValue([])
  api.getCartMessagePage.mockImplementation(async (id) => ({
    items: await api.getCartMessages(id),
    next_cursor: null,
}))
  getStoreTags.mockResolvedValue([
    { storeid: 3, enterprisename: 'DoorDash', active_cart_count: 1 },
    { storeid: 8, enterprisename: 'Target', active_cart_count: 1 },
  ])
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

async function saveSixDollars() {
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes>
        <Route path="/messages/:cartId" element={<MessagingPage />} />
      </Routes>
    </MemoryRouter>
  )
  await user.click(await screen.findByRole('button', { name: 'Edit your contribution' }))
  const editInput = screen.getByLabelText('Your contribution')
  await waitFor(() => expect(editInput.value).toBe('5.00'))
  await user.clear(editInput)
  await user.type(editInput, '6.00')
  expect(Number(editInput.value)).toBe(6)
  await user.click(screen.getByRole('button', { name: 'Save', exact: true }))
}

test('leaves the cart through the participant API', async () => {
  const user = userEvent.setup()
  api.leaveCart.mockResolvedValue(null)
  api.getMyMessageCarts
    .mockResolvedValueOnce([cart])
    .mockResolvedValue([])

  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId?" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )

  await user.click(await screen.findByRole('button', { name: /Manage Cart/ }))
  await user.click(screen.getByRole('menuitem', { name: 'Leave Cart' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave cart', exact: true }))

  await waitFor(() => {
    expect(api.leaveCart).toHaveBeenCalledWith(10)
  })
})

test('owner can edit the cart name and target minimum', async () => {
  const user = userEvent.setup()
  api.updateCartFields
    .mockResolvedValueOnce({ ...cart, title: 'Updated cart' })
    .mockResolvedValueOnce({ ...cart, title: 'Updated cart', minimumamount: '40.00' })

  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )

  await user.click(await screen.findByRole('button', { name: 'Edit cart name' }))
  const nameInput = screen.getByRole('textbox', { name: 'Cart name' })
  await user.clear(nameInput)
  await user.type(nameInput, 'Updated cart')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(api.updateCartFields).toHaveBeenNthCalledWith(1, 10, { title: 'Updated cart' })
  expect(await screen.findByRole('heading', { name: 'Updated cart' })).toBeTruthy()

  await user.click(screen.getByRole('button', { name: 'Edit target minimum' }))
  const minimumInput = screen.getByRole('spinbutton', { name: 'Target minimum' })
  await user.clear(minimumInput)
  await user.type(minimumInput, '40')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(api.updateCartFields).toHaveBeenNthCalledWith(2, 10, { minimumamount: '40' })
})

test('owner can change the store or service tag', async () => {
  const user = userEvent.setup()
  api.updateCartFields.mockResolvedValue({ ...cart, storeid: 8 })

  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )

  const editStoreButton = await screen.findByRole('button', { name: 'Edit store or service tag' })
  await waitFor(() => expect(editStoreButton.disabled).toBe(false))
  await user.click(editStoreButton)
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Store or service tag' }),
    '8'
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))

  expect(api.updateCartFields).toHaveBeenCalledWith(10, { storeid: 8 })
  expect(await screen.findByText('Target')).toBeTruthy()
})

test('owner can create and assign a custom store or service tag', async () => {
  const user = userEvent.setup()
  createStoreTag.mockResolvedValue({
    storeid: 11,
    enterprisename: 'Local Market',
    active_cart_count: 0,
  })
  api.updateCartFields.mockResolvedValue({ ...cart, storeid: 11 })

  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )

  const editStoreButton = await screen.findByRole('button', { name: 'Edit store or service tag' })
  await waitFor(() => expect(editStoreButton.disabled).toBe(false))
  await user.click(editStoreButton)
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'Store or service tag' }),
    'other'
  )
  await user.type(screen.getByRole('textbox', { name: 'New store or service tag' }), 'Local Market')
  await user.click(screen.getByRole('button', { name: 'Save' }))

  expect(createStoreTag).toHaveBeenCalledWith('Local Market')
  expect(api.updateCartFields).toHaveBeenCalledWith(10, { storeid: 11 })
  expect(await screen.findByText('Local Market')).toBeTruthy()
})

test('owner can transfer ownership to an active cart participant', async () => {
  const user = userEvent.setup()
  api.getCartMembers.mockResolvedValue([
    participant,
    { ...participant, userid: 8, amountcontributed: '10.00' },
  ])
  api.getPublicUser.mockResolvedValue({ name: 'Other User' })
  api.transferCartOwner.mockResolvedValue({ ...cart, owneruserid: 8 })
  vi.spyOn(window, 'confirm').mockReturnValue(true)

  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )

  await user.click(await screen.findByRole('button', { name: 'Edit cart owner' }))
  await user.selectOptions(
    screen.getByRole('combobox', { name: 'New cart owner' }),
    '8'
  )
  await user.click(screen.getByRole('button', { name: 'Transfer' }))
  await user.click(screen.getByRole('button', { name: 'Transfer ownership' }))

  await waitFor(() => {
    expect(api.transferCartOwner).toHaveBeenCalledWith(10, 8)
  })
})

test('switches between cart overview and conversation views', async () => {
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )

  expect(await screen.findByRole('heading', { name: 'Cart setup' })).toBeTruthy()
  const setupGrid = document.querySelector('.cart-details .setup-grid')
  expect(setupGrid.textContent).toContain('Cart nameCart #10')
  expect(setupGrid.textContent).toContain('Cart ownerTest User')
  await user.click(screen.getByRole('button', { name: 'Open messages' }))
  expect(await screen.findByRole('heading', { name: 'Conversation for Cart #10' })).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Cart details' }))
  expect(await screen.findByRole('heading', { name: 'Cart setup' })).toBeTruthy()
})

test('links cart members, the owner, and message authors to their profiles', async () => {
  const user = userEvent.setup()
  api.getCartMembers.mockResolvedValue([
    participant,
    { ...participant, userid: 8, amountcontributed: '10.00' },
  ])
  api.getPublicUser.mockResolvedValue({ name: 'Other User' })
  api.getCartMessages.mockResolvedValue([{
    messageid: 55,
    cartid: 10,
    userid: 8,
    messagetext: 'Hello',
    timestamp: '2026-12-14T16:00:00Z',
  }])

  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )

  const ownerLink = await screen.findByRole('link', { name: 'Test User' })
  expect(ownerLink.getAttribute('href')).toBe('/profile/7')
  const memberLink = await screen.findByRole('link', { name: "View Other User's profile" })
  expect(memberLink.getAttribute('href')).toBe('/profile/8')

  await user.click(screen.getByRole('button', { name: 'Open messages' }))
  const authorLinks = await screen.findAllByRole('link', { name: "View Other User's profile" })
  expect(authorLinks).toHaveLength(2)
  expect(authorLinks.every(link => link.getAttribute('href') === '/profile/8')).toBe(true)
})

test('groups closed carts in a collapsible section below owned and joined', async () => {
  const user = userEvent.setup()
  api.getMyMessageCarts.mockResolvedValue([
    cart,
    { ...cart, cartid: 11, status: 'Closed' },
    { ...cart, cartid: 12, owneruserid: 8, status: 'Canceled' },
    { ...cart, cartid: 13, owneruserid: 8 },
  ])

  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )

  expect(
    await screen.findByRole('heading', { name: /^Owned.*1$/ }),
  ).toBeTruthy()
  expect(
    screen.getByRole('heading', { name: /^Joined.*1$/ }),
  ).toBeTruthy()
  const closedSummary = screen.getByText(/^Cart history.*2$/)
  expect(closedSummary.closest('details').open).toBe(false)
  await user.click(closedSummary)
  expect(await screen.findByRole('button', { name: /Cart #11/ })).toBeTruthy()
  expect(screen.getByRole('button', { name: /Cart #12/ })).toBeTruthy()
})

test('cart owner can kick an active participant and refresh the collected total', async () => {
  const user = userEvent.setup()
  api.getMyMessageCarts
    .mockResolvedValueOnce([{ ...cart, currentamount: '15.00' }])
    .mockResolvedValue([{ ...cart, currentamount: '5.00' }])
  api.getCartMembers.mockResolvedValue([
    participant,
    { ...participant, userid: 8, amountcontributed: '10.00' },
  ])
  api.getPublicUser.mockResolvedValue({ name: 'Other User' })
  api.kickCartParticipant.mockResolvedValue(null)
  vi.spyOn(window, 'confirm').mockReturnValue(true)

  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )

  const kickButton = await screen.findByRole('button', { name: 'Kick Other User' })
  expect(document.querySelectorAll('.share-grid > div')[1].textContent).toContain('$15.00')
  await user.click(kickButton)
  await user.click(screen.getByRole('button', { name: 'Remove participant' }))

  await waitFor(() => {
    expect(api.kickCartParticipant).toHaveBeenCalledWith(10, 8)
    expect(document.querySelectorAll('.share-grid > div')[1].textContent).toContain('$5.00')
  })
  expect(screen.queryByText('Other User')).toBeNull()
})

test('saves the contribution and updates the total', async () => {
  api.updateMyContribution.mockResolvedValue({
    ...participant,
    amountcontributed: '6.00',
  })
  api.getMyMessageCarts
    .mockResolvedValue([{ ...cart, currentamount: '6.00' }])
    .mockResolvedValueOnce([cart])
  await saveSixDollars()
  expect(
    await screen.findByText('$6.00', {
      selector: '.share-grid strong',
    }),
  ).toBeTruthy()
  expect(
    screen.getByText('$6.00', { selector: '.contribution-inline-editor strong' }),
  ).toBeTruthy()
  expect(api.updateMyContribution)
    .toHaveBeenCalledWith(10, '6.00')
})

test('shows an error when saving fails', async () => {
  api.updateMyContribution.mockRejectedValue(new Error('Save failed'))
  await saveSixDollars()
  expect(await screen.findByText('Save failed')).toBeTruthy()
  expect(
    screen.getByText('$5.00', { selector: '.share-grid strong' })
  ).toBeTruthy()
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
  api.getMyMessageCarts.mockResolvedValue([cart, otherCart])
  api.getCartMembers.mockImplementation(id => Promise.resolve([
    id === 11 ? otherParticipant : participant,
  ]))
  let finishSave
  api.updateMyContribution.mockReturnValue(new Promise(resolve => { finishSave = resolve }))
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  await user.click(await screen.findByRole('button', { name: 'Edit your contribution' }))
  fireEvent.change(await screen.findByLabelText('Your contribution'), { target: { value: '6.00' } })
  await user.click(screen.getByRole('button', { name: 'Save', exact: true }))
  await user.click(await screen.findByRole('button', { name: /Cart #11/ }))
  expect(screen.queryByRole('button', { name: 'Save', exact: true })).toBeNull()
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
  api.getMyMessageCarts.mockResolvedValue([cart, otherCart])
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
  await user.click(screen.getByRole('button', { name: 'Open messages' }))
  expect(await screen.findByRole('heading', { name: 'Conversation for Cart #11' })).toBeTruthy()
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
  await user.click(screen.getByRole('button', { name: 'Open messages' }))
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
    .mockResolvedValueOnce([cart])
    .mockResolvedValue([{ ...cart, currentamount: '6.00' }])
  vi.useFakeTimers()
  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  await act(async () => {
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    await Promise.resolve(); await Promise.resolve()
  })
  expect(screen.getByText('Paid')).toBeTruthy()

  await act(async () => {
    vi.advanceTimersByTime(5000)
    await Promise.resolve(); await Promise.resolve()
  })
  expect(api.getCartMembers).toHaveBeenCalledTimes(2)
  fireEvent.click(screen.getByRole('button', { name: 'Edit your contribution' }))
  fireEvent.change(screen.getByLabelText('Your contribution'), { target: { value: '6.00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save', exact: true }))
  await act(async () => {
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    await Promise.resolve(); await Promise.resolve()
  })
  expect(screen.getByText('$6.00', { selector: '.contribution-inline-editor strong' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Confirm Payment' })).toBeTruthy()

  await act(async () => finishStaleRefresh([staleParticipant]))
  expect(screen.getByText('$6.00', { selector: '.contribution-inline-editor strong' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Confirm Payment' })).toBeTruthy()
  expect(screen.queryByText('Paid')).toBeNull()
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
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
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
  expect(screen.getByText('Paid')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Confirm Payment' })).toBeNull()

  await act(async () => finishStaleRefresh([unpaidParticipant]))
  expect(screen.getByText('Paid')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Confirm Payment' })).toBeNull()
})

test('loads earlier messages and refreshes their edits and deletions', async () => {
  const recent = {messageid: 100,cartid: 10,userid: 8,messagetext: 'Recent message',timestamp: '2026-12-02T00:00:00Z',}
  const cursor = {timestamp: recent.timestamp,messageid: recent.messageid,
  }
  let earlierMessages = [{messageid: 50,cartid: 10,userid: 8,messagetext: 'Earlier message',timestamp: '2026-12-01T00:00:00Z',
  }]
  api.getCartMessagePage.mockImplementation((_id, before) =>
    Promise.resolve(before
      ? { items: earlierMessages, next_cursor: null }
      : { items: [recent], next_cursor: cursor }
    )
  )
  vi.useFakeTimers()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes>
        <Route path="/messages/:cartId" element={<MessagingPage />} />
      </Routes>
    </MemoryRouter>
  )
  async function finishRequests() {
    await act(async () => {
      for (let i = 0; i < 10; i++) await Promise.resolve()
    })
  }
  await finishRequests()
  fireEvent.click(
    screen.getByRole('button', { name: 'Load earlier messages' })
  )
  await finishRequests()
  expect(api.getCartMessagePage).toHaveBeenCalledWith(10, cursor)
  expect(screen.getByText('Earlier message')).toBeTruthy()
  expect(screen.getByText('Recent message')).toBeTruthy()
  earlierMessages = [{
    ...earlierMessages[0],
    messagetext: 'Earlier message edited',
  }]
  await act(async () => { vi.advanceTimersByTime(5000) })
  await finishRequests()
  expect(screen.getByText('Earlier message edited')).toBeTruthy()
  expect(screen.queryByText('Earlier message')).toBeNull()
  earlierMessages = []
  await act(async () => { vi.advanceTimersByTime(5000) })
  await finishRequests()
  expect(screen.queryByText('Earlier message edited')).toBeNull()
  expect(screen.getByText('Recent message')).toBeTruthy()
})

test.each(['edit', 'delete'])(
  'ignores a stale refresh after a successful %s',
  async action => {
    const message = {messageid: 88,cartid: 10,userid: 7,messagetext: 'Original message',timestamp: '2026-12-01T00:00:00Z',}
    let finishRefresh
    api.getCartMessagePage
      .mockResolvedValueOnce({
        items: [message],
        next_cursor: null,
      })
      .mockImplementationOnce(() =>
        new Promise(resolve => { finishRefresh = resolve })
      )
    api.updateCartMessage.mockResolvedValue({
      ...message,
      messagetext: 'Updated message',
    })
    api.deleteCartMessage.mockResolvedValue(null)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.useFakeTimers()
    async function finishRequests() {
      await act(async () => {
        for (let i = 0; i < 10; i++) await Promise.resolve()
      })
    }
    try {
      render(
        <MemoryRouter initialEntries={['/messages/10']}>
          <Routes>
            <Route
              path="/messages/:cartId"
              element={<MessagingPage />}
            />
          </Routes>
        </MemoryRouter>
      )
      await finishRequests()
      await act(async () => { vi.advanceTimersByTime(5000) })
      if (action === 'edit') {
        fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
        fireEvent.change(screen.getByLabelText('Edit message'), {
          target: { value: 'Updated message' },
        })
        fireEvent.click(
          screen.getByRole('button', { name: 'Save', exact: true })
        )
      } else {
        fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
        fireEvent.click(screen.getByRole('button', { name: 'Delete message' }))
      }
      await finishRequests()
      await act(async () => finishRefresh({
        items: [message],
        next_cursor: null,
      }))
      expect(screen.queryByText('Original message')).toBeNull()
      if (action === 'edit') {
        expect(screen.getByText('Updated message')).toBeTruthy()
      }
    } finally {
      confirm.mockRestore()
    }
  }
)

const leavingUsers = [
  { role: 'owner', owneruserid: 7 },
  { role: 'participant', owneruserid: 99 },
]

async function openLeaveDetails(owneruserid) {
  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes>
        <Route
          path="/messages/:cartId?"
          element={<MessagingPage />}
        />
      </Routes>
    </MemoryRouter>,
  )

  const user = userEvent.setup()
  const trigger = await screen.findByRole('button', { name: /Manage Cart/ })
  await user.click(trigger)
  return screen.findByRole('menuitem', { name: 'Leave Cart' })
}

test.each(leavingUsers)(
  '$role can decline leaving without an API request',
  async ({ owneruserid }) => {
    api.getMyMessageCarts.mockResolvedValue([
      { ...cart, owneruserid },
    ])

    const confirmation = vi.spyOn(window, 'confirm')
      .mockReturnValue(false)

    const user = userEvent.setup()
    const button = await openLeaveDetails(owneruserid)
    await user.click(button)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Go back' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.leaveCart).not.toHaveBeenCalled()
    expect(button.disabled).toBe(false)
  },
)

test.each(leavingUsers)(
  '$role can leave and the cart is removed from the list',
  async ({ owneruserid }) => {
    api.getMyMessageCarts
      .mockResolvedValueOnce([{ ...cart, owneruserid }])
      .mockResolvedValue([])

    api.leaveCart.mockResolvedValue(null)
    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const user = userEvent.setup()
    const button = await openLeaveDetails(owneruserid)
    await user.click(button)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave cart', exact: true }))

    await waitFor(() => {
      expect(api.leaveCart).toHaveBeenCalledExactlyOnceWith(10)
      expect(
        screen.queryByRole('button', { name: /Cart #10/ }),
      ).toBeNull()
    })
  },
)

test.each(leavingUsers)(
  '$role can retry after leaving fails',
  async ({ owneruserid }) => {
    api.getMyMessageCarts.mockResolvedValue([
      { ...cart, owneruserid },
    ])

    api.leaveCart.mockRejectedValueOnce(
      new Error('Could not leave this cart'),
    )

    vi.spyOn(window, 'confirm').mockReturnValue(true)

    const user = userEvent.setup()
    const button = await openLeaveDetails(owneruserid)
    await user.click(button)
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave cart', exact: true }))

    expect((await screen.findByRole('alert')).textContent)
      .toContain('Could not leave this cart')

    expect(button.disabled).toBe(false)
    expect(api.leaveCart).toHaveBeenCalledExactlyOnceWith(10)

    api.leaveCart.mockResolvedValueOnce(null)
    api.getMyMessageCarts.mockResolvedValue([])

    await user.click(screen.getByRole('button', { name: /Manage Cart/ }))
    await user.click(screen.getByRole('menuitem', { name: 'Leave Cart' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Leave cart', exact: true }))

    await waitFor(() => {
      expect(api.leaveCart).toHaveBeenCalledTimes(2)
      expect(
        screen.queryByRole('button', { name: /Cart #10/ }),
      ).toBeNull()
    })
  },
)

async function openOwnedCartDetails() {
  render(
    <MemoryRouter initialEntries={['/messages/10?view=details']}>
      <Routes>
        <Route
          path="/messages/:cartId?"
          element={<MessagingPage />}
        />
      </Routes>
    </MemoryRouter>,
  )
  await screen.findByRole('heading', { name: 'Cart setup' })
}

test('owner can increase maximum participants and refresh available spots', async () => {
  const user = userEvent.setup()
  const updated = { ...cart, max_participant_count: 5 }
  api.updateCartFields.mockResolvedValue(updated)
  api.getMyMessageCarts.mockResolvedValue([cart])

  await openOwnedCartDetails()
  await user.click(await screen.findByRole('button', { name: 'Edit maximum participants' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Maximum participants' }), '5')
  await user.click(screen.getByRole('button', { name: 'Save', exact: true }))

  await waitFor(() => expect(api.updateCartFields).toHaveBeenCalledWith(10, { max_participant_count: 5 }))
  expect(await screen.findByText('5 · 4 spots available')).toBeTruthy()
  await waitFor(() => expect(api.getCartMembers).toHaveBeenCalledTimes(2))
})

test('owner can reduce capacity to the current active participant count', async () => {
  const user = userEvent.setup()
  const updated = { ...cart, max_participant_count: 2 }
  api.getCartMembers.mockResolvedValue([
    participant,
    { ...participant, userid: 8 },
  ])
  api.updateCartFields.mockResolvedValue(updated)
  api.getMyMessageCarts.mockResolvedValue([cart])

  await openOwnedCartDetails()
  await user.click(await screen.findByRole('button', { name: 'Edit maximum participants' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Maximum participants' }), '2')
  await user.click(screen.getByRole('button', { name: 'Save', exact: true }))

  await waitFor(() => expect(api.updateCartFields).toHaveBeenCalledWith(10, { max_participant_count: 2 }))
  expect(await screen.findByText('2 · 0 spots available')).toBeTruthy()
})

test('capacity editor rejects values below active count and outside 2–10', async () => {
  const user = userEvent.setup()
  api.getCartMembers.mockResolvedValue([
    participant,
    { ...participant, userid: 8 },
    { ...participant, userid: 9 },
  ])

  await openOwnedCartDetails()
  await user.click(await screen.findByRole('button', { name: 'Edit maximum participants' }))
  const select = screen.getByRole('combobox', { name: 'Maximum participants' })
  expect(within(select).queryByRole('option', { name: '2' })).toBeNull()
  expect([...select.options].map(option => Number(option.value))).toEqual([3, 4, 5, 6, 7, 8, 9, 10])
  expect(api.updateCartFields).not.toHaveBeenCalled()
})

test('owner can update pickup location and coordinates using autocomplete', async () => {
  const user = userEvent.setup()
  api.getMyMessageCarts.mockResolvedValue([cart])
  api.updateCartFields.mockResolvedValue({
    ...cart,
    location: 'Amherst Center, Amherst, MA',
    pickup_latitude: 42.3732,
    pickup_longitude: -72.5199,
  })

  await openOwnedCartDetails()
  await user.click(await screen.findByRole('button', { name: 'Edit pickup location' }))
  await user.click(screen.getByRole('button', { name: 'Select suggested place' }))
  await user.click(screen.getByRole('button', { name: 'Save', exact: true }))

  await waitFor(() => expect(api.updateCartFields).toHaveBeenCalledWith(10, {
    location: 'Amherst Center, Amherst, MA',
    pickup_latitude: 42.3732,
    pickup_longitude: -72.5199,
  }))
  expect((await screen.findAllByText('Amherst Center, Amherst, MA')).length).toBeGreaterThan(0)
})

test('pickup location stays locked while another active participant is present', async () => {
  api.getCartMembers.mockResolvedValue([
    participant,
    { ...participant, userid: 8 },
  ])

  await openOwnedCartDetails()
  const editLocation = await screen.findByRole('button', { name: 'Edit pickup location' })
  expect(editLocation.disabled).toBe(true)
  expect(screen.getAllByText('Locked after another participant joins').length).toBeGreaterThan(0)
})

test('contribution editor supports cancel and refreshes total after save', async () => {
  const user = userEvent.setup()
  let saved = false
  api.getMyMessageCarts.mockImplementation(async () => [
    { ...cart, currentamount: saved ? '12.00' : cart.currentamount },
  ])
  api.updateMyContribution.mockImplementation(async () => {
    saved = true
    return { ...participant, amountcontributed: '12.00' }
  })

  await openOwnedCartDetails()
  await user.click(await screen.findByRole('button', { name: 'Edit your contribution' }))
  const input = screen.getByRole('spinbutton', { name: 'Your contribution' })
  await user.clear(input)
  await user.type(input, '30')
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.getByText('$5.00', { selector: '.contribution-inline-editor strong' })).toBeTruthy()
  expect(api.updateMyContribution).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Edit your contribution' }))
  const saveInput = screen.getByRole('spinbutton', { name: 'Your contribution' })
  await user.clear(saveInput)
  await user.type(saveInput, '12')
  await user.click(screen.getByRole('button', { name: 'Save', exact: true }))

  await waitFor(() => expect(api.updateMyContribution).toHaveBeenCalledWith(10, '12.00'))
  expect(await screen.findByText('$12.00', { selector: '.contribution-inline-editor strong' })).toBeTruthy()
  expect(screen.getByText('$12.00', { selector: '.share-grid strong' })).toBeTruthy()
  expect(screen.getByText('$13.00', { selector: '.share-grid strong' })).toBeTruthy()
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('48')
})

test('owner can update cart notes', async () => {
  api.updateCartFields.mockResolvedValue({
    ...cart,
    notes: 'Meet outside the library',
  })
  const user = userEvent.setup()
  await openOwnedCartDetails()
  await user.click(
    screen.getByRole('button', { name: 'Edit notes' }),
  )
  await user.type(
    screen.getByRole('textbox', { name: 'Cart notes' }),
    'Meet outside the library',
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(api.updateCartFields).toHaveBeenCalledWith(10, {
    notes: 'Meet outside the library',
  })
  expect(
    await screen.findByText('Meet outside the library'),
  ).toBeTruthy()
})

test('owner can clear cart notes', async () => {
  api.getMyMessageCarts.mockResolvedValue([
    { ...cart, notes: 'Old notes' },
  ])
  api.updateCartFields.mockResolvedValue({
    ...cart,
    notes: null,
  })
  const user = userEvent.setup()
  await openOwnedCartDetails()
  await user.click(
    screen.getByRole('button', { name: 'Edit notes' }),
  )
  await user.clear(
    screen.getByRole('textbox', { name: 'Cart notes' }),
  )
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(api.updateCartFields).toHaveBeenCalledWith(10, {
    notes: null,
  })
  expect(await screen.findByText('No notes added')).toBeTruthy()
})

test('owner can update the deadline using local time', async () => {
  const localDeadline = '2099-12-20T18:30'
  const expectedDeadline = new Date(localDeadline).toISOString()
  api.updateCartFields.mockResolvedValue({
    ...cart,
    deadline: expectedDeadline,
  })
  const user = userEvent.setup()
  await openOwnedCartDetails()
  await user.click(
    screen.getByRole('button', { name: 'Edit deadline' }),
  )
  fireEvent.change(screen.getByLabelText('Cart deadline'), {
    target: { value: localDeadline },
  })
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(api.updateCartFields).toHaveBeenCalledWith(10, {
    deadline: expectedDeadline,
  })
  await waitFor(() => {
    expect(screen.queryByLabelText('Cart deadline')).toBeNull()
  })
})

test('rejects a deadline in the past', async () => {
  const user = userEvent.setup()
  await openOwnedCartDetails()
  await user.click(
    screen.getByRole('button', { name: 'Edit deadline' }),
  )
  fireEvent.change(screen.getByLabelText('Cart deadline'), {
    target: { value: '2000-01-01T12:00' },
  })
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(api.updateCartFields).not.toHaveBeenCalled()
  expect(
    (await screen.findAllByRole('alert')).some(element =>
      element.textContent.includes('Choose a deadline in the future.'),
    ),
  ).toBe(true)
})

test.each(['Closed', 'Completed', 'Canceled'])(
  'hides notes and deadline editors for a %s cart',
  async status => {
    api.getMyMessageCarts.mockResolvedValue([
      { ...cart, status },
    ])
    await openOwnedCartDetails()
    expect(
      screen.queryByRole('button', { name: 'Edit notes' }),
    ).toBeNull()
    expect(
      screen.queryByRole('button', { name: 'Edit deadline' }),
    ).toBeNull()
  },
)

test('completing an open cart closes it before completing it', async () => {
  const user = userEvent.setup()
  api.getMyMessageCarts.mockResolvedValue([cart])
  api.updateCartDetails
    .mockResolvedValueOnce({ ...cart, status: 'Closed' })
    .mockResolvedValueOnce({ ...cart, status: 'Completed' })

  await openOwnedCartDetails()
  await user.click(await screen.findByRole('button', { name: /Manage Cart/ }))
  expect(screen.queryByRole('menuitem', { name: 'Close cart' })).toBeNull()
  await user.click(screen.getByRole('menuitem', { name: 'Complete Cart' }))
  expect(screen.getByText(/disables further messaging and payment confirmation/i)).toBeTruthy()
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Complete cart' }))

  await waitFor(() => expect(api.updateCartDetails).toHaveBeenNthCalledWith(2, 10, { status: 'Completed' }))
  expect(api.updateCartDetails).toHaveBeenNthCalledWith(1, 10, { status: 'Closed' })
})

test.each([
  ['Closed', '2099-12-31T23:59:00Z'],
  ['Active', '2000-01-01T00:00:00Z'],
])('completes a %s cart directly without a close transition', async (status, deadline) => {
  const user = userEvent.setup()
  const target = { ...cart, status, deadline }
  api.getMyMessageCarts.mockResolvedValue([target])
  api.updateCartDetails.mockResolvedValue({ ...target, status: 'Completed' })

  await openOwnedCartDetails()
  await user.click(await screen.findByRole('button', { name: /Manage Cart/ }))
  await user.click(screen.getByRole('menuitem', { name: 'Complete Cart' }))
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Complete cart' }))

  await waitFor(() => expect(api.updateCartDetails).toHaveBeenCalledExactlyOnceWith(10, { status: 'Completed' }))
})

test('keeps the cart Closed and allows retry when completion fails after closing', async () => {
  const user = userEvent.setup()
  api.getMyMessageCarts
    .mockResolvedValueOnce([cart])
    .mockResolvedValueOnce([cart])
    .mockResolvedValue([{ ...cart, status: 'Closed' }])
  api.updateCartDetails
    .mockResolvedValueOnce({ ...cart, status: 'Closed' })
    .mockRejectedValueOnce(new Error('Completion was rejected'))
    .mockResolvedValueOnce({ ...cart, status: 'Completed' })

  await openOwnedCartDetails()
  await user.click(await screen.findByRole('button', { name: /Manage Cart/ }))
  await user.click(screen.getByRole('menuitem', { name: 'Complete Cart' }))
  const confirm = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Complete cart' })
  await user.click(confirm())
  expect(await screen.findByText(/closed but could not be completed/i)).toBeTruthy()
  await user.click(confirm())

  expect(api.updateCartDetails).toHaveBeenCalledTimes(3)
  await waitFor(() => expect(api.updateCartDetails).toHaveBeenLastCalledWith(10, { status: 'Completed' }))
  expect(api.updateCartDetails).toHaveBeenLastCalledWith(10, { status: 'Completed' })
})

test('Manage Cart dismisses with Escape and outside clicks', async () => {
  const user = userEvent.setup()
  await openOwnedCartDetails()
  const trigger = await screen.findByRole('button', { name: /Manage Cart/ })

  await user.click(trigger)
  expect(screen.getByRole('menu', { name: 'Manage cart actions' })).toBeTruthy()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menu')).toBeNull()
  expect(trigger.getAttribute('aria-expanded')).toBe('false')

  await user.click(trigger)
  await user.click(screen.getByRole('heading', { name: 'My Carts' }))
  expect(screen.queryByRole('menu')).toBeNull()
})
