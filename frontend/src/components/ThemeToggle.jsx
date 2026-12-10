import { Moon, Sun } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
import { saveTheme } from '../theme'
import theme from '../styles/theme.module.css'

const colorSchemeQuery = '(prefers-color-scheme: dark)'

function subscribeToSystemTheme(callback) {
  const media = window.matchMedia?.(colorSchemeQuery)
  media?.addEventListener('change', callback)
  return () => media?.removeEventListener('change', callback)
}

function systemPrefersDark() {
  return window.matchMedia?.(colorSchemeQuery)?.matches ?? false
}

export default function ThemeToggle() {
  const [preference, setPreference] = useState(() => globalThis.document?.documentElement.dataset.theme)
  const systemDark = useSyncExternalStore(subscribeToSystemTheme, systemPrefersDark, () => false)
  const dark = preference ? preference === 'dark' : systemDark
  const Icon = dark ? Sun : Moon

  function toggle() {
    const nextTheme = dark ? 'light' : 'dark'
    saveTheme(nextTheme)
    setPreference(nextTheme)
  }

  return (
    <button
      type="button"
      className={theme['theme-toggle']}
      aria-label="Dark mode"
      aria-pressed={dark}
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={toggle}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  )
}
