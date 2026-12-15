// @vitest-environment jsdom
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { CartList } from './CartList'
import { joinCart } from '../../services/cart'
import { MemoryRouter } from 'react-router'

vi.mock('../../services/cart', () => ({ joinCart: vi.fn() }))

const carts = [{
  id: 12,
  owner: 'Test Owner',
  timeLeft: 30,
  store: 'Market',
  pickupLocation: 'Lobby',
  openSpots: 2,
  threshold: 20,
  curr: 5,
}]

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

test('submits a positive contribution and marks the cart joined', async () => {
  const user = userEvent.setup()
  const onJoined = vi.fn()
  render(<MemoryRouter><CartList cartList={carts} onJoined={onJoined} /></MemoryRouter>)

  await user.click(screen.getByRole('button', { name: 'Join Cart' }))
  await user.type(screen.getByLabelText('Your contribution ($)'), '12.50')
  await user.click(screen.getByRole('button', { name: 'Confirm join' }))

  expect(joinCart).toHaveBeenCalledWith(12, '12.50')
  expect(onJoined).toHaveBeenCalledWith(12, 12.5)
  expect(await screen.findByRole('link', { name: 'View Cart' })).toBeTruthy();
})

test('shows a join error and leaves the cart available to retry', async () => {
  joinCart.mockRejectedValue(new Error('Cart is closed'))
  const user = userEvent.setup()
  render(<CartList cartList={carts} onJoined={vi.fn()} />)

  await user.click(screen.getByRole('button', { name: 'Join Cart' }))
  await user.type(screen.getByLabelText('Your contribution ($)'), '12.50')
  await user.click(screen.getByRole('button', { name: 'Confirm join' }))

  expect((await screen.findByRole('alert')).textContent).toContain('Cart is closed')
  expect(screen.getByRole('button', { name: 'Join Cart' }).disabled).toBe(false)
})
