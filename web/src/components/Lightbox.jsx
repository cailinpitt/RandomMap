import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

const BTN =
  'grid h-10 w-10 place-items-center rounded-full bg-white/10 text-lg text-white backdrop-blur transition-colors hover:bg-white/25'

/**
 * Full-screen image viewer over the page. ←/→ and swipes change images, Esc
 * or a click on the backdrop closes it, and "Open in new tab" goes to the
 * full-size original. `labels[i]` captions image i.
 */
export default function Lightbox({ images, index, onIndex, onClose, labels = [] }) {
  const img = images[index]
  const many = images.length > 1
  const step = (d) => onIndex((index + d + images.length) % images.length)
  const touch = useRef(null)
  const closeRef = useRef(null)

  useEffect(() => {
    // Capture phase, so the map page's ←/→ (which change stops) don't also fire.
    const onKey = (e) => {
      const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
      if (e.key === 'Escape') onClose()
      else if (d && many) step(d)
      else return
      e.preventDefault()
      e.stopPropagation()
    }
    addEventListener('keydown', onKey, true)
    return () => removeEventListener('keydown', onKey, true)
  })

  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focused = document.activeElement
    closeRef.current?.focus()
    return () => {
      document.body.style.overflow = prev
      focused?.focus?.()
    }
  }, [])

  const onTouchStart = (e) => {
    const t = e.touches[0]
    touch.current = { x: t.clientX, y: t.clientY }
  }
  const onTouchEnd = (e) => {
    const start = touch.current
    touch.current = null
    if (!start) return
    const t = e.changedTouches[0]
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (dy > 80 && Math.abs(dy) > Math.abs(dx) * 1.5) onClose() // swipe down
    else if (many && Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1)
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={labels[index] || 'Image'}
      className="fixed inset-0 z-50 flex flex-col bg-black/95"
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
    >
      <div className="flex items-center justify-between gap-3 p-3 text-sm text-white">
        <span className="truncate font-medium">
          {labels[index]}
          {many && (
            <span className="ml-2 text-white/60 tabular-nums">
              {index + 1} / {images.length}
            </span>
          )}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <a
            href={img.original || img.full}
            target="_blank"
            rel="noreferrer"
            className="rounded-full bg-white/10 px-3.5 py-2 font-medium backdrop-blur transition-colors hover:bg-white/25"
          >
            Open in new tab ↗
          </a>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className={BTN}>
            ✕
          </button>
        </div>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-3 pb-6" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <img
          key={img.full}
          src={img.full}
          alt={img.alt || ''}
          className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
        />
        {many && (
          <>
            <button type="button" onClick={() => step(-1)} aria-label="Previous image" className={`${BTN} absolute left-3 top-1/2 -translate-y-1/2 max-sm:hidden`}>
              ←
            </button>
            <button type="button" onClick={() => step(1)} aria-label="Next image" className={`${BTN} absolute right-3 top-1/2 -translate-y-1/2 max-sm:hidden`}>
              →
            </button>
          </>
        )}
      </div>
    </div>,
    document.body
  )
}
