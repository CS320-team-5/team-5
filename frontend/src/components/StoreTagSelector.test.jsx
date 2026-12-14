// @vitest-environment jsdom
import { useState } from 'react'
import { render, screen, cleanup } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import StoreTagSelector from './StoreTagSelector'
import { getStoreTags, createStoreTag } from '../services/store'

vi.mock('../services/store', () => ({
  getStoreTags: vi.fn(),
  createStoreTag: vi.fn(),
}))

function TestForm() {
  const [selected, setSelected] = useState(null)
  return (
    <StoreTagSelector value={selected} onChange={setSelected} />
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  getStoreTags.mockResolvedValue([
    { storeid: 6, enterprisename: 'Target', active_cart_count: 2 },
  ])
})

afterEach(cleanup)

test('suggests an existing tag despite a typo', async () => {
  const user = userEvent.setup()
  render(<TestForm />)
  await screen.findByRole('button', { name: '#target' })
  await user.type(screen.getByLabelText('2. Store or Service Tag*'), 'targt')
  await user.click(screen.getByRole('button', { name: '#target' }))
  expect(screen.getByText('Selected: #target')).toBeTruthy()
  expect(document.querySelector('input[name="store"]').value).toBe('6')
  expect(createStoreTag).not.toHaveBeenCalled()
})

test('adds and selects a new tag', async () => {
  createStoreTag.mockResolvedValue({ storeid: 9, enterprisename: 'DoorDash', active_cart_count: 0,
  })
  const user = userEvent.setup()
  render(<TestForm />)
  await screen.findByRole('button', { name: '#target' })
  await user.type(
    screen.getByLabelText('2. Store or Service Tag*'),
    'DoorDash',
  )
  await user.click(
    screen.getByRole('button', { name: 'Add tag "DoorDash"' }),
  )
  expect(createStoreTag).toHaveBeenCalledWith('DoorDash')
  expect(await screen.findByText('Selected: #doordash')).toBeTruthy()
  expect(document.querySelector('input[name="store"]').value).toBe('9')
})

test('shows an error when adding a tag fails', async () => {
  createStoreTag.mockRejectedValue(new Error('Could not add tag.'))
  const user = userEvent.setup()
  render(<TestForm />)
  await screen.findByRole('button', { name: '#target' })
  await user.type(
    screen.getByLabelText('2. Store or Service Tag*'),
    'DoorDash',
  )
  await user.click(
    screen.getByRole('button', { name: 'Add tag "DoorDash"' }),
  )
  expect((await screen.findByRole('alert')).textContent)
    .toContain('Could not add tag.')
  expect(document.querySelector('input[name="store"]').value).toBe('')
})