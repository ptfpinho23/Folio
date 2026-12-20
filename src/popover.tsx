import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export type Anchor = { left: number; right: number; top: number; bottom: number }
export function Popover({
  anchor,
  above = false,
  align = 'start',
  dock = false,
  className = '',
  close,
  children,
}: {
  anchor: Anchor
  above?: boolean
  align?: 'start' | 'center' | 'end'
  dock?: boolean
  className?: string
  close: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    const viewport = window.visualViewport
    function place() {
      if (dock) {
        // The layout viewport can extend underneath the Android keyboard.
        const top = viewport?.offsetTop ?? 0
        const left = viewport?.offsetLeft ?? 0
        const width = viewport?.width ?? innerWidth
        const height = viewport?.height ?? innerHeight
        el.style.maxHeight = Math.max(0, height - 16) + 'px'
        el.style.width = Math.min(460, width - 16) + 'px'
        el.style.left = left + (width - el.offsetWidth) / 2 + 'px'
        const sel = window.getSelection()
        const rect = sel?.rangeCount && !sel.isCollapsed ? sel.getRangeAt(0).getBoundingClientRect() : anchor
        const bottom = top + height - el.offsetHeight - 8
        // Leave the native selection handles reachable. Prefer the bottom
        // since Android usually places its clipboard menu above the word.
        const spaceAbove = rect.top - top
        const spaceBelow = top + height - rect.bottom
        const nearKeyboard = rect.bottom + 35 > bottom && spaceAbove > spaceBelow
        el.style.top = (nearKeyboard ? top + 8 : bottom) + 'px'
        return
      }
      const w = el.offsetWidth,
        h = el.offsetHeight
      const x =
        align === 'start'
          ? anchor.left
          : align === 'end'
            ? anchor.right - w
            : (anchor.left + anchor.right - w) / 2
      const up = above ? anchor.top > h + 14 : anchor.bottom + h + 14 > innerHeight && anchor.top > h + 14
      const y = up ? anchor.top - h - 8 : anchor.bottom + 8
      el.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px'
      el.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px'
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(el)
    function outside(e: Event) {
      if (!el.contains(e.target as Node)) close()
    }
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', escape, true)
    document.addEventListener('scroll', dock ? place : outside, true)
    window.addEventListener('resize', dock ? place : close)
    if (dock) {
      viewport?.addEventListener('resize', place)
      viewport?.addEventListener('scroll', place)
    }
    return () => {
      observer.disconnect()
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', escape, true)
      document.removeEventListener('scroll', dock ? place : outside, true)
      window.removeEventListener('resize', dock ? place : close)
      viewport?.removeEventListener('resize', place)
      viewport?.removeEventListener('scroll', place)
    }
  })
  return createPortal(
    <div ref={ref} className={'popover ' + className}>
      {children}
    </div>,
    document.body,
  )
}
