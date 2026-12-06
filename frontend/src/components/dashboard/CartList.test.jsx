// @vitest-environment jsdom
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { CartList } from './CartList'
import { joinCart } from '../../services/cart'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'

vi.mock('../../services/cart', () => ({ joinCart: vi.fn() }))

const carts = [{
  id: 12,
  owner: 'Test Owner',
  timeLeft: 30,
  store: 'Market',
  pickupLocation: 'Lobby',
  openSpots: 0,
  threshold: 20,
  curr: 5,
}]

beforeEach(() => vi.resetAllMocks())
afterEach(cleanup)

test('submits a positive contribution and marks the cart joined', async () => {
  const user = userEvent.setup()
  const onJoined = vi.fn()
  joinCart.mockResolvedValue({ cartid: 12, userid: 5, status: 'Active', amountcontributed: '12.50', joindate: '2026-12-06', joined_at: null })
  render(<MemoryRouter><CartList cartList={carts} onJoined={onJoined} /></MemoryRouter>)

  await user.click(screen.getByRole('button', { name: 'Join Cart' }))
  await user.type(screen.getByLabelText('Your contribution ($)'), '12.50')
  await user.click(screen.getByRole('button', { name: 'Confirm join' }))

  expect(joinCart).toHaveBeenCalledWith(12, '12.50')
  expect(onJoined).toHaveBeenCalledWith(12, expect.objectContaining({ amountcontributed: '12.50' }))
})

test('shows a join error and leaves the cart available to retry', async () => {
  joinCart.mockRejectedValue(new Error('Cart is closed'))
  const user = userEvent.setup()
  render(<MemoryRouter><CartList cartList={carts} onJoined={vi.fn()} /></MemoryRouter>)

  await user.click(screen.getByRole('button', { name: 'Join Cart' }))
  await user.type(screen.getByLabelText('Your contribution ($)'), '12.50')
  await user.click(screen.getByRole('button', { name: 'Confirm join' }))

  expect((await screen.findByRole('alert')).textContent).toContain('Cart is closed')
  expect(screen.getByRole('button', { name: 'Join Cart' }).disabled).toBe(false)
})

test('validates an invalid contribution before sending a join or rejoin request', async () => {
  const user = userEvent.setup()
  render(<MemoryRouter><CartList cartList={carts} onJoined={vi.fn()} /></MemoryRouter>)
  await user.click(screen.getByRole('button', { name: 'Join Cart' }))
  await user.type(screen.getByLabelText('Your contribution ($)'), '0')
  await user.click(screen.getByRole('button', { name: 'Confirm join' }))
  expect(joinCart).not.toHaveBeenCalled()
})

test('shows rejoin for an inactive prior member and opens messages for a current member', async () => {
  const user = userEvent.setup()
  const RoutePath = () => <output data-testid="current-path">{useLocation().pathname}</output>
  render(<MemoryRouter initialEntries={['/dashboard']}><Routes>
    <Route path="/dashboard" element={<CartList cartList={[{ ...carts[0], hasParticipated: true }]} onJoined={vi.fn()} />} />
    <Route path="/messages/:cartId" element={<RoutePath />} />
  </Routes></MemoryRouter>)
  expect(screen.getByRole('button', { name: 'Rejoin Cart' })).toBeTruthy()
  const current = render(<MemoryRouter initialEntries={['/dashboard']}><Routes>
    <Route path="/dashboard" element={<CartList cartList={[{ ...carts[0], isMember: true }]} onJoined={vi.fn()} />} />
    <Route path="/messages/:cartId" element={<RoutePath />} />
  </Routes></MemoryRouter>)
  await user.click(screen.getByRole('button', { name: 'Open Cart' }))
  expect(screen.getByTestId('current-path').textContent).toBe('/messages/12')
  current.unmount()
})

test('rejects a nonpositive contribution before calling the join endpoint', async () => {
  const user = userEvent.setup()
  render(<MemoryRouter><CartList cartList={carts} onJoined={vi.fn()} /></MemoryRouter>)
  await user.click(screen.getByRole('button', { name: 'Join Cart' }))
  const amount = screen.getByLabelText('Your contribution ($)')
  await user.type(amount, '0')
  fireEvent.submit(amount.closest('form'))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(joinCart).not.toHaveBeenCalled()
})
