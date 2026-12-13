// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent, act, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router'
import { beforeEach, afterEach, test, expect, vi } from 'vitest'
import MessagingPage from './MessagingPage'
import * as api from '../services/message'

vi.mock('../services/message', () => ({
  confirmCartPayment: vi.fn(),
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
  leaveCart: vi.fn(),
  cancelCart: vi.fn(),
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
})

afterEach(() => { cleanup(); vi.useRealTimers() })

async function saveSixDollars() {
  const user = userEvent.setup()
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes>
        <Route path="/messages/:cartId" element={<MessagingPage />} />
      </Routes>
    </MemoryRouter>
  )
  await user.click(
    await screen.findByRole('button', { name: 'Edit contribution' })
  )
  const input = await screen.findByLabelText('Your contribution')
  await waitFor(() => {
    expect(input.value).toBe('5.00')
  })
  await user.clear(input)
  await user.type(input, '6.00')
  expect(Number(input.value)).toBe(6)
  await user.click(
    screen.getByRole('button', { name: 'Save contribution' })
  )
}

test('saves the contribution and updates the total', async () => {
  api.updateMyContribution.mockResolvedValue({...participant, amountcontributed: '6.00',})
  api.getMyMessageCarts
    .mockResolvedValue([{ ...cart, currentamount: '6.00' }])
    .mockResolvedValueOnce([cart])
  await saveSixDollars()
  expect(
    await screen.findByText('$6.00', { selector: '.cart-total' })
  ).toBeTruthy()
  expect(screen.queryByLabelText('Your contribution')).toBeNull()
  expect(
    screen.getByRole('button', { name: 'Edit contribution' })
  ).toBeTruthy()
  expect(api.updateMyContribution).toHaveBeenCalledWith(10, '6.00')
})

test('shows an error when saving fails', async () => {
  api.updateMyContribution.mockRejectedValue(new Error('Save failed'))
  await saveSixDollars()
  expect(await screen.findByText('Save failed')).toBeTruthy()
  expect(
    screen.getByText('$5.00', { selector: '.cart-total' })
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
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes><Route path="/messages/:cartId" element={<MessagingPage />} /></Routes>
    </MemoryRouter>
  )
  await user.click(
    await screen.findByRole('button', { name: 'Edit contribution' })
  )
  fireEvent.change(await screen.findByLabelText('Your contribution'), { target: { value: '6.00' } })
  await user.click(screen.getByRole('button', { name: 'Save contribution' }))
  await user.click(await screen.findByRole('button', { name: /Cart #11/ }))
  await user.click(await screen.findByRole('button', { name: 'Edit contribution' }))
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
    .mockResolvedValueOnce([cart])
    .mockResolvedValue([{ ...cart, currentamount: '6.00' }])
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
  expect(screen.getByText('Paid')).toBeTruthy()

  await act(async () => {
    vi.advanceTimersByTime(5000)
    await Promise.resolve(); await Promise.resolve()
  })
  expect(api.getCartMembers).toHaveBeenCalledTimes(2)
  fireEvent.click(
    screen.getByRole('button', { name: 'Edit contribution' })
  )
  fireEvent.change(screen.getByLabelText('Your contribution'), { target: { value: '6.00' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save contribution' }))
  await act(async () => {
    await Promise.resolve(); await Promise.resolve(); await Promise.resolve()
    await Promise.resolve(); await Promise.resolve()
  })
  fireEvent.click(screen.getByRole('button', { name: 'Edit contribution' }))
  expect(screen.getByLabelText('Your contribution').value).toBe('6.00')
  expect(screen.getByRole('button', { name: 'Confirm Payment' })).toBeTruthy()

  await act(async () => finishStaleRefresh([staleParticipant]))
  expect(screen.getByLabelText('Your contribution').value).toBe('6.00')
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

const cartActions = [
  {
    kind: 'cancel',
    button: 'Cancel Cart',
    title: 'Cancel this cart?',
    owneruserid: 7,
  },
  {
    kind: 'leave',
    button: 'Leave Cart',
    title: 'Leave this cart?',
    owneruserid: 99,
  },
]

async function openCartAction(action) {
  const user = userEvent.setup()
  api.getMyMessageCarts.mockResolvedValue([
    { ...cart, owneruserid: action.owneruserid },
  ])
  render(
    <MemoryRouter initialEntries={['/messages/10']}>
      <Routes>
        <Route
          path="/messages/:cartId?"
          element={<MessagingPage />}
        />
      </Routes>
    </MemoryRouter>,
  )
  await user.click(
    await screen.findByRole('button', { name: action.button }),
  )
  const dialog = await screen.findByRole('dialog', {
    name: action.title,
  })
  return { user, dialog }
}

test.each(cartActions)(
  '$kind: going back makes no API request',
  async action => {
    const { user, dialog } = await openCartAction(action)
    expect(api.leaveCart).not.toHaveBeenCalled()
    expect(api.cancelCart).not.toHaveBeenCalled()
    await user.click(
      within(dialog).getByRole('button', { name: 'Go back' }),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(api.leaveCart).not.toHaveBeenCalled()
    expect(api.cancelCart).not.toHaveBeenCalled()
    expect(
      screen.getByRole('button', { name: action.button }),
    ).toBeTruthy()
  },
)

test.each(cartActions)(
  '$kind: confirming updates My Carts',
  async action => {
    const request = action.kind === 'cancel'
      ? api.cancelCart
      : api.leaveCart
    request.mockResolvedValue(
      action.kind === 'cancel'
        ? { ...cart, status: 'Canceled' }
        : undefined,
    )
    const { user, dialog } = await openCartAction(action)
    await user.click(
      within(dialog).getByRole('button', {
        name: action.button,
      }),
    )
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull()
    })
    expect(request).toHaveBeenCalledExactlyOnceWith(10)
    const sidebar = screen.getByRole('complementary', {
      name: 'My Carts',
    })
    if (action.kind === 'cancel') {
      expect(
        within(sidebar).getByRole('button', {
          name: /Cart #10/,
        }).textContent,
      ).toContain('Canceled')
      expect(screen.queryByLabelText('Message')).toBeNull()
    } else {
      expect(
        within(sidebar).queryByRole('button', {
          name: /Cart #10/,
        }),
      ).toBeNull()
    }
  },
)

test.each(cartActions)(
  '$kind: a failed request keeps the dialog available for retry',
  async action => {
    const request = action.kind === 'cancel'
      ? api.cancelCart
      : api.leaveCart
    request.mockRejectedValueOnce(
      new Error('Please try again'),
    )
    const { user, dialog } = await openCartAction(action)
    await user.click(
      within(dialog).getByRole('button', {
        name: action.button,
      }),
    )
    expect(
      (await within(dialog).findByRole('alert')).textContent,
    ).toContain('Please try again')
    expect(
      within(dialog).getByRole('button', {
        name: action.button,
      }).disabled,
    ).toBe(false)
    const sidebar = screen.getByRole('complementary', {
      name: 'My Carts',
    })
    expect(
      within(sidebar).getByRole('button', {
        name: /Cart #10/,
      }),
    ).toBeTruthy()
    expect(request).toHaveBeenCalledExactlyOnceWith(10)
  },
)