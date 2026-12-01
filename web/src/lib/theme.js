import { useEffect, useState } from 'react'

const isDark = () => document.documentElement.classList.contains('dark')

export const setDark = (dark) => {
  document.documentElement.classList.toggle('dark', dark)
  localStorage.setItem('theme', dark ? 'dark' : 'light')
  dispatchEvent(new Event('themechange'))
}

/** Current theme, re-rendering when it changes. */
export const useDark = () => {
  const [dark, set] = useState(isDark)
  useEffect(() => {
    const on = () => set(isDark())
    addEventListener('themechange', on)
    return () => removeEventListener('themechange', on)
  }, [])
  return dark
}

export const useMediaQuery = (query) => {
  const [matches, set] = useState(() => matchMedia(query).matches)
  useEffect(() => {
    const mq = matchMedia(query)
    const on = () => set(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [query])
  return matches
}
