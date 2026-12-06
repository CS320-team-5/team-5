// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router'
import { DashboardContent } from './DashboardContent'

afterEach(cleanup)

function renderBrowse(overrides = {}) {
  const onFiltersChange = vi.fn()
  const props = {
    cartList: [],
    filters: { q: '', storeType: '', minimumReached: false, minOwnerRating: '', radiusKm: 25, sort: 'deadline' },
    onFiltersChange,
    onJoined: vi.fn(),
    isLoading: false,
    loadError: null,
    onRetry: vi.fn(),
    locationState: 'idle',
    locationMessage: '',
    hasLocation: false,
    onEnableLocation: vi.fn(),
    onClearLocation: vi.fn(),
    ...overrides,
  }
  const view = render(<MemoryRouter><DashboardContent {...props} /></MemoryRouter>)
  return { ...props, ...view }
}

test('search and browse filters report their values to the page', () => {
  const { onFiltersChange } = renderBrowse()
  fireEvent.change(screen.getByLabelText('Search carts'), { target: { value: 'Market' } })
  fireEvent.change(screen.getByLabelText('Store type'), { target: { value: 'groceries' } })
  fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'newest' } })
  fireEvent.change(screen.getByLabelText('Owner rating'), { target: { value: '4' } })
  fireEvent.click(screen.getByLabelText('Minimum reached'))

  expect(onFiltersChange).toHaveBeenNthCalledWith(1, { q: 'Market' })
  expect(onFiltersChange).toHaveBeenNthCalledWith(2, { storeType: 'groceries' })
  expect(onFiltersChange).toHaveBeenNthCalledWith(3, { sort: 'newest' })
  expect(onFiltersChange).toHaveBeenNthCalledWith(4, { minOwnerRating: '4' })
  expect(onFiltersChange).toHaveBeenNthCalledWith(5, { minimumReached: true })
})

test('location is opt-in and enables distance options only after consent', () => {
  const onEnableLocation = vi.fn()
  const onClearLocation = vi.fn()
  const { rerender } = render(<MemoryRouter><DashboardContent
    cartList={[]} filters={{ q: '', storeType: '', minimumReached: false, minOwnerRating: '', radiusKm: 25, sort: 'deadline' }}
    onFiltersChange={vi.fn()} onJoined={vi.fn()} isLoading={false} loadError={null} onRetry={vi.fn()}
    locationState="idle" locationMessage="" hasLocation={false} onEnableLocation={onEnableLocation} onClearLocation={onClearLocation}
  /></MemoryRouter>)
  expect(screen.queryByRole('option', { name: 'Nearest to me' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Use my location' }))
  expect(onEnableLocation).toHaveBeenCalledOnce()
  rerender(<MemoryRouter><DashboardContent
    cartList={[]} filters={{ q: '', storeType: '', minimumReached: false, minOwnerRating: '', radiusKm: 25, sort: 'deadline' }}
    onFiltersChange={vi.fn()} onJoined={vi.fn()} isLoading={false} loadError={null} onRetry={vi.fn()}
    locationState="ready" locationMessage="Location enabled" hasLocation onEnableLocation={onEnableLocation} onClearLocation={onClearLocation}
  /></MemoryRouter>)
  expect(screen.getByRole('option', { name: 'Nearest to me' })).toBeTruthy()
  expect(screen.getByLabelText('Within')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Turn off distance' }))
  expect(onClearLocation).toHaveBeenCalledOnce()
})

test('shows readable loading, retryable error, and empty states', () => {
  const { rerender, onRetry } = renderBrowse({ isLoading: true })
  expect(screen.getByText('Loading carts…')).toBeTruthy()
  rerender(<MemoryRouter><DashboardContent
    cartList={[]} filters={{ q: '', storeType: '', minimumReached: false, minOwnerRating: '', radiusKm: 25, sort: 'deadline' }}
    onFiltersChange={vi.fn()} onJoined={vi.fn()} isLoading={false} loadError="Network unavailable" onRetry={onRetry}
    locationState="idle" locationMessage="" hasLocation={false} onEnableLocation={vi.fn()} onClearLocation={vi.fn()}
  /></MemoryRouter>)
  expect(screen.getByRole('alert').textContent).toContain('Network unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(onRetry).toHaveBeenCalledOnce()
  rerender(<MemoryRouter><DashboardContent
    cartList={[]} filters={{ q: '', storeType: '', minimumReached: false, minOwnerRating: '', radiusKm: 25, sort: 'deadline' }}
    onFiltersChange={vi.fn()} onJoined={vi.fn()} isLoading={false} loadError={null} onRetry={vi.fn()}
    locationState="idle" locationMessage="" hasLocation={false} onEnableLocation={vi.fn()} onClearLocation={vi.fn()}
  /></MemoryRouter>)
  expect(screen.getByRole('heading', { name: 'No matching carts yet' })).toBeTruthy()
})
