const storageKey = 'cocart-theme'

export function restoreTheme() {
  let savedTheme
  try {
    savedTheme = window.localStorage.getItem(storageKey)
  } catch {
    // The system theme still works when storage is blocked.
  }

  if (savedTheme === 'light' || savedTheme === 'dark') {
    document.documentElement.dataset.theme = savedTheme
  } else {
    delete document.documentElement.dataset.theme
  }
}

export function saveTheme(theme) {
  document.documentElement.dataset.theme = theme
  try {
    window.localStorage.setItem(storageKey, theme)
  } catch {
    // Keep the selected theme for this page even when storage is blocked.
  }
}
