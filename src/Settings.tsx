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
