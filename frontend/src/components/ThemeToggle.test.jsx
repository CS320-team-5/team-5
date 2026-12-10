// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { restoreTheme } from '../theme'
import ThemeToggle from './ThemeToggle'

function mockSystemTheme(matches) {
  const media = Object.assign(new EventTarget(), { matches })
  vi.stubGlobal('matchMedia', () => media)
  return (nextMatches) => {
    media.matches = nextMatches
    media.dispatchEvent(new Event('change'))
  }
}

afterEach(() => {
  cleanup()
  window.localStorage.clear()
  delete document.documentElement.dataset.theme
  vi.unstubAllGlobals()
})

test('follows system changes until a theme is selected', () => {
  const setSystemTheme = mockSystemTheme(false)
  restoreTheme()
  render(<ThemeToggle />)

  const toggle = screen.getByRole('button', { name: 'Dark mode' })
  expect(toggle.getAttribute('aria-pressed')).toBe('false')
  act(() => setSystemTheme(true))
  expect(toggle.getAttribute('aria-pressed')).toBe('true')
  expect(document.documentElement.dataset.theme).toBeUndefined()
  expect(window.localStorage.getItem('cocart-theme')).toBeNull()
})

test.each([
  { systemDark: false, selected: 'dark' },
  { systemDark: true, selected: 'light' },
])('persists a manual $selected selection across reloads', async ({ systemDark, selected }) => {
  const setSystemTheme = mockSystemTheme(systemDark)
  const user = userEvent.setup()
  const { unmount } = render(<ThemeToggle />)

  await user.click(screen.getByRole('button', { name: 'Dark mode' }))
  expect(document.documentElement.dataset.theme).toBe(selected)
  expect(window.localStorage.getItem('cocart-theme')).toBe(selected)

  unmount()
  delete document.documentElement.dataset.theme
  restoreTheme()
  render(<ThemeToggle />)

  const toggle = screen.getByRole('button', { name: 'Dark mode' })
  expect(document.documentElement.dataset.theme).toBe(selected)
  act(() => setSystemTheme(!systemDark))
  act(() => setSystemTheme(systemDark))
  expect(toggle.getAttribute('aria-pressed')).toBe(String(selected === 'dark'))
})
