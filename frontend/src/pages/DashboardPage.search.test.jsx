// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import DashboardPage from './DashboardPage'
import { getActiveCart } from '../services/cart'
import { getStoreTags } from '../services/store'
import { getPublicUser, getProfileRatingCounts } from '../services/user'

vi.mock('../components/Banner', () => ({
  default: () => null,
}))

vi.mock('../services/cart', async importOriginal => ({
  ...await importOriginal(),
  getActiveCart: vi.fn(),
  joinCart: vi.fn(),
  getProfileRatingCounts: vi.fn(),
}))

vi.mock('../services/store', () => ({
  getStoreTags: vi.fn(),
}))

vi.mock('../services/user', () => ({
  getPublicUser: vi.fn(),
  getProfileRatingCounts: vi.fn(),
}))

const originalGeolocation = Object.getOwnPropertyDescriptor(
  navigator,
  'geolocation',
)
beforeEach(() => {
  vi.resetAllMocks()
  mockLocation()
  getProfileRatingCounts.mockResolvedValue([0, 0, 0, 0, 0])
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

afterEach(() => {
  cleanup()
  if (originalGeolocation) {
    Object.defineProperty(
      navigator,
      'geolocation',
      originalGeolocation,
    )
  } else {
    Reflect.deleteProperty(navigator, 'geolocation')
  }
})

async function openDashboard() {
  render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  )
  await screen.findByText('Weekend groceries')
}

async function chooseSort(user, value) {
  const labels = {
    recommended: 'Recommended',
    nearest: 'Nearest first',
    closing: 'Closing soon',
    rating: 'Highest rated',
    spots: 'Most available spots',
  }
  await user.click(screen.getByRole('button', { name: /^Sort by:/ }))
  await user.click(screen.getByRole('option', { name: labels[value] }))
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
  await user.click(screen.getByRole('button', { name: 'Filters' }))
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

function prepareDiscoveryCarts() {
  const deadlineAfter = hours =>
    new Date(Date.now() + hours * 3_600_000).toISOString()
  getActiveCart.mockResolvedValue([
    {cartid: 1, storeid: 6,owneruserid: 10,title: 'Weekend groceries',location: 'Library lobby',notes: 'Bring reusable bags',deadline: deadlineAfter(2),minimumamount: '25.00',
      currentamount: '5.00',max_participant_count: 3,curr_participant_count: 2,pickup_latitude: '42.38',pickup_longitude: '-72.52',
    },
    {cartid:
      2,storeid: 8,owneruserid: 20,title: 'Evening dinner',location: 'Student union',notes: 'Meet at the entrance',deadline: deadlineAfter(1),minimumamount: '30.00',
      currentamount: '10.00',max_participant_count: 10,curr_participant_count: 2,pickup_latitude: '42.57',pickup_longitude: '-72.52',
    },
    {cartid: 3,storeid: 6,owneruserid: 30,title: 'Unrated cart',location: 'Pickup pending',deadline: deadlineAfter(3),minimumamount: '20.00',currentamount: '2.00',
      max_participant_count: 2,curr_participant_count: 2,pickup_latitude: null,pickup_longitude: null,
    },
  ])

  getProfileRatingCounts.mockImplementation(async id => {
    if (id === 10) return [0, 0, 0, 1, 0]
    if (id === 20) return [0, 0, 0, 1, 4]
    return [0, 0, 0, 0, 0]
  })
}

function displayedTitles() {
  return [...document.querySelectorAll('#cart-list .store-title')]
    .map(element => element.textContent)
    .filter(title =>
      [
        'Weekend groceries',
        'Evening dinner',
        'Unrated cart',
      ].includes(title),
    )
}

function mockLocation(denied = false) {
  const getCurrentPosition = vi.fn((success, failure) => {
    if (denied) {
      failure({ code: 1 })
    } else {
      success({
        coords: {
          latitude: 42.37,
          longitude: -72.52,
        },
      })
    }
  })

  Object.defineProperty(navigator, 'geolocation', {
    configurable: true,
    value: { getCurrentPosition },
  })
  return getCurrentPosition
}

test.each([
  ['closing', ['Evening dinner', 'Weekend groceries', 'Unrated cart']],
  ['rating', ['Evening dinner', 'Weekend groceries', 'Unrated cart']],
  ['spots', ['Evening dinner', 'Weekend groceries', 'Unrated cart']],
])('sorts carts by %s', async (sort, expected) => {
  prepareDiscoveryCarts()
  await openDashboard()
  await chooseSort(userEvent.setup(), sort)
  expect(displayedTitles()).toEqual(expected)
})

test('filters by owner rating and includes unrated owners under Any', async () => {
  prepareDiscoveryCarts()
  const user = userEvent.setup()
  await openDashboard()

  await user.click(screen.getByRole('button', { name: 'Filters' }))

  const rating = screen.getByRole('slider', {
    name: 'Minimum owner rating',
  })

  fireEvent.change(rating, { target: { value: '4' } })
  expect(displayedTitles()).toEqual([
    'Weekend groceries',
    'Evening dinner',
  ])

  fireEvent.change(rating, { target: { value: '4.8' } })
  expect(displayedTitles()).toEqual(['Evening dinner'])

  fireEvent.change(rating, { target: { value: '0' } })
  expect(displayedTitles()).toHaveLength(3)
})

test('combines search and filters and clears them along with sorting', async () => {
  prepareDiscoveryCarts()
  const user = userEvent.setup()
  await openDashboard()

  await user.click(screen.getByRole('button', { name: '#target' }))
  await user.type(screen.getByLabelText(/search by/i), 'reusable bags')
  await user.click(screen.getByRole('button', { name: 'Filters' }))

  fireEvent.change(
    screen.getByRole('slider', { name: 'Minimum owner rating' }),
    { target: { value: '4.8' } },
  )

  await chooseSort(user, 'rating')
  expect(displayedTitles()).toEqual([])

  await user.click(
    screen.getByRole('button', { name: 'Clear filters' }),
  )

  expect(displayedTitles()).toHaveLength(3)
  expect(screen.getByLabelText(/search by/i).value).toBe('')
  expect(
    screen.getByRole('slider', {
      name: 'Minimum owner rating',
    }).value,
  ).toBe('0')
  expect(screen.getByRole('button', { name: 'Sort by: Recommended' })).toBeTruthy()
})

test('uses current location automatically and supports distance filtering', async () => {
  prepareDiscoveryCarts()
  const getCurrentPosition = mockLocation()
  const user = userEvent.setup()
  await openDashboard()

  expect(getCurrentPosition).toHaveBeenCalledTimes(1)

  await chooseSort(user, 'nearest')
  expect(displayedTitles()).toEqual([
    'Weekend groceries',
    'Evening dinner',
    'Unrated cart',
  ])

  await user.click(screen.getByRole('button', { name: 'Filters' }))
  expect(screen.getByText('Current location')).toBeTruthy()
  expect(screen.queryByLabelText('Pickup location')).toBeNull()

  await user.click(
    screen.getByRole('checkbox', { name: 'Limit pickup distance' }),
  )
  expect(displayedTitles()).toEqual(['Weekend groceries'])

  fireEvent.change(
    screen.getByRole('slider', { name: /Pickup distance/ }),
    { target: { value: '25' } },
  )
  expect(displayedTitles()).toEqual([
    'Weekend groceries',
    'Evening dinner',
  ])

  await user.click(
    screen.getByRole('button', { name: 'Update location' }),
  )
  expect(getCurrentPosition).toHaveBeenCalledTimes(2)

  await user.click(
    screen.getByRole('button', { name: 'Clear filters' }),
  )
  expect(displayedTitles()).toHaveLength(3)
})

test('keeps carts available when location is denied and allows retry', async () => {
  prepareDiscoveryCarts()
  const getCurrentPosition = mockLocation(true)
  const user = userEvent.setup()
  await openDashboard()

  await user.click(screen.getByRole('button', { name: 'Filters' }))

  expect((await screen.findByRole('alert')).textContent)
    .toContain('Location access was denied')

  expect(displayedTitles()).toHaveLength(3)
  await user.click(screen.getByRole('button', { name: 'Sort by: Recommended' }))
  expect(
    screen.getByRole('option', { name: 'Nearest first' }).disabled,
  ).toBe(true)
  expect(
    screen.getByRole('checkbox', {
      name: 'Limit pickup distance',
    }).disabled,
  ).toBe(true)

  getCurrentPosition.mockImplementationOnce(success => {
    success({
      coords: {
        latitude: 42.37,
        longitude: -72.52,
      },
    })
  })

  await user.click(screen.getByRole('button', { name: 'Try again' }))

  expect(getCurrentPosition).toHaveBeenCalledTimes(2)
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByText('Current location')).toBeTruthy()
  await user.click(screen.getByRole('button', { name: 'Sort by: Recommended' }))
  expect(
    screen.getByRole('option', { name: 'Nearest first' }).disabled,
  ).toBe(false)
})
