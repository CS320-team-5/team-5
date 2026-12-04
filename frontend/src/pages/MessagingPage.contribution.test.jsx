// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Routes, Route } from 'react-router'
import { beforeEach, afterEach, test, expect, vi } from 'vitest'
import MessagingPage from './MessagingPage'
import * as api from '../services/message'

vi.mock('../services/message', () => ({
  getMyProfile: vi.fn(),
  getMyMessageCarts: vi.fn(),
  getCartMembers: vi.fn(),
  getCartMessages: vi.fn(),
  getPublicUser: vi.fn(),
  sendCartMessage: vi.fn(),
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
}

beforeEach(() => {
  vi.resetAllMocks()
  api.getMyProfile.mockResolvedValue({ userid: 7, name: 'Test User' })
  api.getMyMessageCarts.mockResolvedValue([cart])
  api.getCartMembers.mockResolvedValue([participant])
  api.getCartMessages.mockResolvedValue([])
})

afterEach(cleanup)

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
  await user.clear(input)
  await user.type(input, '6.00')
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
  expect(await screen.findByText('$6.00')).toBeTruthy()
  expect(api.updateMyContribution).toHaveBeenCalledWith(10, '6.00')
})

test('shows an error when saving fails', async () => {
  api.updateMyContribution.mockRejectedValue(new Error('Save failed'))
  await saveSixDollars()
  expect(await screen.findByText('Save failed')).toBeTruthy()
  expect(screen.getByText('$5.00')).toBeTruthy()
})