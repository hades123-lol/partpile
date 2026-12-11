import { createContext, useContext, useEffect, useState } from 'react'

export type Theme = 'system' | 'light' | 'dark'

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key)
    return value === null ? fallback : JSON.parse(value) as T
  } catch { return fallback }
}

export function writeLocal(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch { return false }
}

export const PREF = { accent: 'partpile-accent', motion: 'partpile-motion', view: 'partpile-view', spell: 'partpile-spell', awake: 'partpile-awake' } as const
export const accents = { orange: ['Orange', '#eb4b19'], blue: ['Blue', '#2f6bff'], green: ['Green', '#12a15a'], purple: ['Purple', '#7c4dff'], pink: ['Pink', '#e5387a'] } as const
export type Accent = keyof typeof accents
/** Puts the saved accent colour and motion choice on the page. Call at start and after a change. */
export function applyAppearance() {
  const accent = readLocal<string>(PREF.accent, 'orange')
  const root = document.documentElement
  if (accent in accents && accent !== 'orange') root.dataset.accent = accent; else delete root.dataset.accent
  if (readLocal<boolean>(PREF.motion, false)) root.dataset.motion = 'off'; else delete root.dataset.motion
}
/** A saved choice on this phone that re-renders when it changes. */
export function usePref<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => readLocal<T>(key, fallback))
  const set = (next: T) => { writeLocal(key, next); setValue(next); applyAppearance() }
  return [value, set] as const
}

export function useThemeState() {
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = readLocal<Theme>('partpile-theme', 'system')
    return saved === 'light' || saved === 'dark' ? saved : 'system'
  })
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    writeLocal('partpile-theme', theme)
    const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#131417' : '#ececee')
  }, [theme])
  return { theme, setTheme }
}
export const ThemeContext = createContext<ReturnType<typeof useThemeState>>({ theme: 'system', setTheme: () => {} })
export const useTheme = () => useContext(ThemeContext)
export const isDark = (theme: Theme) => theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
