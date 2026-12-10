// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import DashboardPage from './DashboardPage'
import { getActiveCart } from '../services/cart'
import { getStoreTags } from '../services/store'
import { getPublicUser } from '../services/user'

vi.mock('../components/Banner', () => ({
  default: () => null,
}))

vi.mock('../services/cart', async importOriginal => ({
  ...await importOriginal(),
  getActiveCart: vi.fn(),
  joinCart: vi.fn(),
}))

vi.mock('../services/store', () => ({
  getStoreTags: vi.fn(),
}))

vi.mock('../services/user', () => ({
  getPublicUser: vi.fn(),
}))

beforeEach(() => {
  vi.resetAllMocks()
  const deadline = new Date(Date.now() + 86_400_000).toISOString()
  getActiveCart.mockResolvedValue([
    {
      cartid: 1,
      storeid: 6,
      owneruserid: 10,
      title: 'Weekend groceries',
      notes: 'Bring reusable bags',
      location: 'Library lobby',
      deadline,
      minimumamount: '25.00',
      currentamount: '5.00',
    },
    {
      cartid: 2,
      storeid: 8,
      owneruserid: 20,
      title: 'Evening dinner',
      notes: 'Meet at the entrance',
      location: 'Student union',
      deadline,
      minimumamount: '30.00',
      currentamount: '10.00',
    },
  ])

  getStoreTags.mockResolvedValue([
    { storeid: 6, enterprisename: 'Target', active_cart_count: 1 },
    { storeid: 8, enterprisename: 'DoorDash', active_cart_count: 1 },
  ])

  getPublicUser.mockImplementation(async id => ({
    userid: id,
    name: id === 10 ? 'Kensley Rene' : 'Robert',
  }))
})

afterEach(cleanup)

async function openDashboard() {
  render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  )
  await screen.findByText('Weekend groceries')
}

test.each([
  'Weekend groceries',
  'Kensley',
  'Target',
  'reusable bags',
  'Library lobby',
  'targt',
])('search finds the cart using "%s"', async query => {
  const user = userEvent.setup()
  await openDashboard()
  await user.type(screen.getByLabelText(/search by/i), query)
  expect(screen.getByText('Weekend groceries')).toBeTruthy()
  expect(screen.queryByText('Evening dinner')).toBeNull()
})

test('filters by tag and restores all carts', async () => {
  const user = userEvent.setup()
  await openDashboard()
  await user.click(screen.getByRole('button', { name: '#target' }))
  expect(screen.getByText('Weekend groceries')).toBeTruthy()
  expect(screen.queryByText('Evening dinner')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Clear filters' }))
  expect(screen.getByText('Weekend groceries')).toBeTruthy()
  expect(screen.getByText('Evening dinner')).toBeTruthy()
})

test('shows a message when nothing matches', async () => {
  const user = userEvent.setup()
  await openDashboard()
  await user.type(
    screen.getByLabelText(/search by/i),
    'zzzzzzzzzzzz',
  )
  expect(screen.getByText('No carts match your search.')).toBeTruthy()
  expect(screen.queryByText('Weekend groceries')).toBeNull()
  expect(screen.queryByText('Evening dinner')).toBeNull()
})