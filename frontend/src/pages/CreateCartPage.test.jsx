// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { CreateCartPage } from './CreateCartPage'
import { createCart, getActiveCart } from '../services/cart'
import { getStoreTags } from '../services/store'
import { getPublicUser } from '../services/user'

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ session: null, status: 'ready' }),
}))

vi.mock('../services/cart', async importOriginal => ({
  ...await importOriginal(),
  createCart: vi.fn(),
  getActiveCart: vi.fn(),
}))

vi.mock('../services/store', () => ({
  getStoreTags: vi.fn(),
}))

vi.mock('../services/user', () => ({
  getCurrentUser: vi.fn().mockResolvedValue(null),
  getPublicUser: vi.fn(),
}))

vi.mock('../components/Banner', () => ({
  default: () => <header />,
}))

vi.mock('../components/StoreTagSelector', () => ({
  default: ({ onChange }) => (
    <>
      <button
        type="button"
        onClick={() => onChange({ storeid: 3, enterprisename: 'DoorDash' })}
      >
        Select DoorDash
      </button>
      <input type="hidden" name="store" value="3" />
    </>
  ),
}))

vi.mock('@geoapify/react-geocoder-autocomplete', () => ({
  GeoapifyContext: ({ children }) => children,
  GeoapifyGeocoderAutocomplete: ({ onUserInput, placeSelect }) => (
    <div>
      <input
        aria-label="Pickup location"
        onChange={event => onUserInput(event.target.value)}
      />
      <button
        type="button"
        onClick={() => placeSelect({
          properties: { formatted: 'Central Library', lat: 47.6, lon: -122.3 },
        })}
      >
        Select suggested location
      </button>
    </div>
  ),
}))

beforeEach(() => {
  vi.resetAllMocks()
  getPublicUser.mockResolvedValue({
    userid: 7,
    name: 'Test Owner',
  })
  getActiveCart.mockResolvedValue([])
  getStoreTags.mockResolvedValue([
    { storeid: 3, enterprisename: 'DoorDash', active_cart_count: 0 },
  ])
  createCart.mockResolvedValue({ title: 'Dinner run' })
})

afterEach(cleanup)

async function fillRequiredFields(user, container, locationMode) {
  const titleInput = await screen.findByRole('textbox', {
    name: /cart title/i,
  })
  await waitFor(() => expect(titleInput.disabled).toBe(false))
  await user.clear(titleInput)
  await user.type(titleInput, 'Dinner run')
  await user.click(screen.getByRole('button', { name: 'Select DoorDash' }))
  await user.type(screen.getByLabelText(/Target Minimum/i), '50')
  await user.type(screen.getByLabelText("Total collected"), '14')
  if (locationMode === 'manual') {
    await user.type(screen.getByRole('textbox', { name: 'Pickup location' }), 'home')
  } else {
    await user.click(screen.getByRole('button', { name: 'Select suggested location' }))
  }
  fireEvent.change(container.querySelector('#deadline-input'), {
    target: { value: '2099-12-19T12:50' },
  })
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Create Cart' }).disabled).toBe(false)
  })
}

test('creates a cart using a manually entered pickup location without coordinates', async () => {
  const user = userEvent.setup()
  const { container } = render(
    <MemoryRouter><CreateCartPage /></MemoryRouter>
  )

  await fillRequiredFields(user, container, 'manual')
  await user.click(screen.getByRole('button', { name: 'Create Cart' }))

  await waitFor(() => expect(createCart).toHaveBeenCalledWith(expect.objectContaining({
    location: 'home',
    pickup_latitude: null,
    pickup_longitude: null,
  })))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('preserves coordinates when a suggested pickup location is selected', async () => {
  const user = userEvent.setup()
  const { container } = render(
    <MemoryRouter><CreateCartPage /></MemoryRouter>
  )

  await fillRequiredFields(user, container, 'suggested')
  await user.click(screen.getByRole('button', { name: 'Create Cart' }))

  await waitFor(() => expect(createCart).toHaveBeenCalledWith(expect.objectContaining({
    location: 'Central Library',
    pickup_latitude: 47.6,
    pickup_longitude: -122.3,
  })))
})

test('suggests carts within 1.5 miles and excludes distant or unmapped carts', async () => {
  const deadline = new Date(Date.now() + 86_400_000).toISOString()

  const baseCart = {
    storeid: 3,
    owneruserid: 7,
    status: 'Active',
    deadline,
    minimumamount: '50.00',
    currentamount: '10.00',
    max_participant_count: 4,
    curr_participant_count: 1,
    pickup_longitude: '-122.3',
  }

  getActiveCart.mockResolvedValue([
    {
      ...baseCart,
      cartid: 1,
      title: 'Nearby cart',
      location: 'Nearby pickup',
      pickup_latitude: '47.61',
    },
    {
      ...baseCart,
      cartid: 2,
      title: 'Distant cart',
      location: 'Pickup about 35 miles away',
      pickup_latitude: '48.1',
    },
    {
      ...baseCart,
      cartid: 3,
      title: 'Unmapped cart',
      location: 'Unknown coordinates',
      pickup_latitude: null,
      pickup_longitude: null,
    },
  ])

  const user = userEvent.setup()

  render(
    <MemoryRouter>
      <CreateCartPage />
    </MemoryRouter>,
  )

  // Wait until suggestions have loaded.
  await screen.findByText('Nearby cart')

  await user.click(
    screen.getByRole('button', { name: 'Select DoorDash' }),
  )

  // The mocked address is at latitude 47.6, longitude -122.3.
  await user.click(
    screen.getByRole('button', {
      name: 'Select suggested location',
    }),
  )

  await waitFor(() => {
    expect(screen.getByText('Nearby cart')).toBeTruthy()
    expect(screen.queryByText('Distant cart')).toBeNull()
    expect(screen.queryByText('Unmapped cart')).toBeNull()
  })
})