import { useRef, useState } from 'react'

/** A dragged rectangle in screen (client) pixels. */
export type ClientRect = { x: number; y: number; w: number; h: number }

/**
 * Lies over the canvas while a tool needs a dragged rectangle instead of panning: box select, and drawing a shape
 * or sticky at the size you want. Draws the dashed box while dragging. Shift keeps it square (`square`).
 * A press that barely moves is a tap.
 */
export default function DragRectLayer({ active, square, onRect, onTap, cursor = 'crosshair' }: {
  active: boolean
  /** Shift held while dragging keeps the box square (circles, squares) */
  square?: boolean
  onRect: (r: ClientRect, mods: { add: boolean }) => void
  onTap: (at: { x: number; y: number }, mods: { add: boolean }) => void
  cursor?: string
}): JSX.Element | null {
  const [box, setBox] = useState<ClientRect | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  if (!active) return null

  const down = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button > 0) return
    e.preventDefault()
    const host = layer.current!.getBoundingClientRect(), sx = e.clientX, sy = e.clientY, add = e.shiftKey || e.metaKey || e.ctrlKey
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const rectAt = (ev: PointerEvent): ClientRect => {
      let w = ev.clientX - sx, h = ev.clientY - sy
      if (square && ev.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s }
      return { x: Math.min(sx, sx + w), y: Math.min(sy, sy + h), w: Math.abs(w), h: Math.abs(h) }
    }
    const move = (ev: PointerEvent): void => { const r = rectAt(ev); setBox({ ...r, x: r.x - host.left, y: r.y - host.top }) }
    const up = (ev: PointerEvent): void => {
      target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up)
      setBox(null)
      const r = rectAt(ev)
      if (r.w < 6 && r.h < 6) onTap({ x: sx, y: sy }, { add })
      else onRect(r, { add })
    }
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up)
  }

  return (
    <div ref={layer} className="wb-marquee-layer" style={{ cursor }} onPointerDown={down}>
      {box && <div className="wb-marquee" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
    </div>
  )
}
