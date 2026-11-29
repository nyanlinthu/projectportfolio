import { useRef, useState } from 'react'
import { usePicked } from '@/store/usePicked'

type Rect = { x: number; y: number; w: number; h: number }

/**
 * Box select: while the tool is on, drag on the board to draw a rectangle; every card and board item it touches
 * is picked as a group (which then moves, scales and deletes together). Shift / Cmd / Ctrl adds to the current pick.
 * Lies over the canvas like the draw layer, so the drag draws a box instead of panning.
 */
export default function MarqueeLayer({ active, onDone }: { active: boolean; onDone: () => void }): JSX.Element | null {
  const [box, setBox] = useState<Rect | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  if (!active) return null

  const down = (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button > 0) return
    e.preventDefault()
    const host = layer.current!.getBoundingClientRect(), sx = e.clientX, sy = e.clientY, add = e.shiftKey || e.metaKey || e.ctrlKey
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const rectAt = (ev: PointerEvent): Rect => ({ x: Math.min(sx, ev.clientX), y: Math.min(sy, ev.clientY), w: Math.abs(ev.clientX - sx), h: Math.abs(ev.clientY - sy) })
    const move = (ev: PointerEvent): void => { const r = rectAt(ev); setBox({ ...r, x: r.x - host.left, y: r.y - host.top }) }
    const up = (ev: PointerEvent): void => {
      target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up); target.removeEventListener('pointercancel', up)
      setBox(null)
      const r = rectAt(ev)
      if (r.w < 4 && r.h < 4) { if (!add) usePicked.getState().clear(); return } // a tap on empty space clears
      const hit = [...document.querySelectorAll<HTMLElement>('.wb-stage .wb-el[data-rel-id], .wb-stage .wb-node[data-rel-id]')]
        .filter((n) => { const b = n.getBoundingClientRect(); return b.right > r.x && b.left < r.x + r.w && b.bottom > r.y && b.top < r.y + r.h })
        .map((n) => n.dataset.relId!)
      const prev = add ? usePicked.getState().ids : []
      usePicked.setState({ ids: [...new Set([...prev, ...hit])] })
      if (hit.length) onDone() // hand back to Move and select so the group can be dragged straight away
    }
    target.addEventListener('pointermove', move); target.addEventListener('pointerup', up); target.addEventListener('pointercancel', up)
  }

  return (
    <div ref={layer} className="wb-marquee-layer" onPointerDown={down}>
      {box && <div className="wb-marquee" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
    </div>
  )
}
