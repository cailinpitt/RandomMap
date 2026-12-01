import { useEffect, useState } from 'react'

// Tiny client-side router. GitHub Pages serves 404.html (a copy of
// index.html) for unknown paths, so deep links like /stop/123 boot the SPA.
export const navigate = (to) => {
  if (to === location.pathname) return
  history.pushState({}, '', to)
  dispatchEvent(new PopStateEvent('popstate'))
  window.scrollTo(0, 0)
}

export const usePath = () => {
  const [path, setPath] = useState(location.pathname)
  useEffect(() => {
    const onPop = () => setPath(location.pathname)
    addEventListener('popstate', onPop)
    return () => removeEventListener('popstate', onPop)
  }, [])
  return path
}

/** <a> that navigates without a page load (still a real link for new tabs). */
export const Link = ({ to, children, ...props }) => (
  <a
    href={to}
    onClick={(e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
      e.preventDefault()
      navigate(to)
    }}
    {...props}
  >
    {children}
  </a>
)
