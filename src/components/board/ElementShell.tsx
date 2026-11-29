import { useCanvasDrag } from 'canvas-kit'
import { topZ } from '@/lib/stack'
import { isOnPool, useElementStore } from '@/store/useElementStore'
import { BoardElement } from '@/types'
import { PeerMark } from './Presence'
import { endPoolDrag, groupMoved, pick, pickModifier, usePicked } from '@/store/usePicked'

export const DRAG_Z = 100000 // above any stacking value while something is being carried

interface ShellProps { el: BoardElement; selected: boolean; onTap: () => void; className?: string; children: React.ReactNode
  /** show a corner handle when selected: 'both' sets width and height, 'width' keeps the aspect ratio (images) */
  resize?: 'both' | 'width' }

const MIN_W = 60, MIN_H = 30

/**
 * Draggable wrapper. `freeform-el` tells the canvas not to pan when the pointer starts here; `data-rel-id` lets
 * arrows find it. Dropping an element puts it on top of whatever it was dropped onto.
 */
export default function Shell({ el, selected, onTap, className, children, resize }: ShellProps): JSX.Element {
  const update = useElementStore((s) => s.update)
  const picked = usePicked((s) => s.ids.includes(el.id))
  const drag = useCanvasDrag({ x: el.x, y: el.y,
    onMove: (x, y) => {
      const dx = x - el.x, dy = y - el.y
      // a swimlane board stays behind what is on it, and carries what sits on it
      update(el.id, { x, y, z: el.kind === 'pool' ? el.z : topZ() })
      if (el.kind === 'pool') {
        for (const e of useElementStore.getState().elements)
          if (isOnPool(el, e)) update(e.id, { x: e.x + dx, y: e.y + dy })
        endPoolDrag()
      }
      groupMoved(el.id, dx, dy)
    },
    onTap: () => { if (pickModifier()) pick(el.id); else onTap() }, liftScale: 1.02, dragZ: DRAG_Z })
  // Corner handle. The board may be zoomed, so screen pixels are divided by the element's on-screen scale.
  const startResize = (e: React.PointerEvent<HTMLSpanElement>): void => {
    e.stopPropagation(); e.preventDefault()
    const box = (e.currentTarget.parentElement as HTMLElement)
    const r = box.getBoundingClientRect(), scale = box.offsetWidth ? r.width / box.offsetWidth : 1
    const w0 = box.offsetWidth, h0 = box.offsetHeight, sx = e.clientX, sy = e.clientY
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent): void => {
      const w = Math.max(MIN_W, Math.round(w0 + (ev.clientX - sx) / scale))
      update(el.id, resize === 'width' ? { dw: w } : { dw: w, dh: Math.max(MIN_H, Math.round(h0 + (ev.clientY - sy) / scale)) })
    }
    const up = (): void => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up) }
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up)
  }
  // Stacking goes through a CSS variable, not an inline z-index: the drag hook writes inline z-index itself while
  // carrying and clears it afterwards, which would wipe out (or go stale against) a value set here.
  return (
    <div ref={drag.ref} data-rel-id={el.id} className={`freeform-el wb-el ${className ?? ''} ${selected ? 'is-selected' : ''} ${picked ? 'is-picked' : ''}`}
      style={{ ...drag.style, left: el.x, top: el.y, '--z': el.z ?? 0,
        ...(resize && el.dw ? { width: el.dw, maxWidth: 'none' } : {}), ...(resize === 'both' && el.dh ? { minHeight: el.dh, '--dh': `${el.dh}px` } : {}) } as React.CSSProperties} {...drag.handlers}>
      {children}
      {resize && selected && <span className="wb-resize" role="slider" aria-label="Drag to resize" onPointerDown={startResize} />}
      <PeerMark id={el.id} />
    </div>
  )
}
