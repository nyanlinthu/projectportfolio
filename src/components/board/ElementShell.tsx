import { useCanvasDrag } from 'canvas-kit'
import { topZ } from '@/lib/stack'
import { isOnPool, useElementStore } from '@/store/useElementStore'
import { BoardElement } from '@/types'
import { PeerMark } from './Presence'
import { CORNERS, DIRS, Dir, handlePos } from './resizeHandles'
import { endPoolDrag, groupMoved, pick, pickModifier, usePicked } from '@/store/usePicked'

export const DRAG_Z = 100000 // above any stacking value while something is being carried

interface ShellProps { el: BoardElement; selected: boolean; onTap: () => void; className?: string; children: React.ReactNode
  /** show resize handles when selected: 'both' = all edges and corners (width and height), 'width' = corners only, keeping the aspect ratio (images) */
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
  // Edge and corner handles. Dragging a west/north handle also moves the element so the opposite side stays put.
  // The board may be zoomed, so screen pixels are divided by the element's on-screen scale.
  const startResize = (dir: Dir) => (e: React.PointerEvent<HTMLSpanElement>): void => {
    e.stopPropagation(); e.preventDefault()
    const box = (e.currentTarget.parentElement as HTMLElement)
    const r = box.getBoundingClientRect(), scale = box.offsetWidth ? r.width / box.offsetWidth : 1
    const w0 = box.offsetWidth, h0 = box.offsetHeight, x0 = el.x, y0 = el.y, sx = e.clientX, sy = e.clientY
    const east = dir.includes('e'), west = dir.includes('w'), south = dir.includes('s'), north = dir.includes('n')
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent): void => {
      const dx = (ev.clientX - sx) / scale, dy = (ev.clientY - sy) / scale
      const w = Math.max(MIN_W, Math.round(east ? w0 + dx : west ? w0 - dx : w0))
      if (resize === 'width') { // aspect kept: height follows width
        const h = Math.round(w * (h0 / w0))
        update(el.id, { dw: w, x: west ? x0 + (w0 - w) : x0, y: north ? y0 + (h0 - h) : y0 })
        return
      }
      const h = Math.max(MIN_H, Math.round(south ? h0 + dy : north ? h0 - dy : h0))
      update(el.id, { dw: w, dh: h, x: west ? x0 + (w0 - w) : x0, y: north ? y0 + (h0 - h) : y0 })
    }
    const up = (): void => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up) }
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up)
  }
  // Rotation handle above the top edge: the angle follows the pointer around the element's centre; Shift snaps to 15°.
  const startRotate = (e: React.PointerEvent<HTMLSpanElement>): void => {
    e.stopPropagation(); e.preventDefault()
    const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2
    const angle = (x: number, y: number): number => (Math.atan2(y - cy, x - cx) * 180) / Math.PI + 90
    const a0 = angle(e.clientX, e.clientY) - (el.rot ?? 0)
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent): void => {
      let a = angle(ev.clientX, ev.clientY) - a0
      if (ev.shiftKey) a = Math.round(a / 15) * 15
      a = ((Math.round(a) % 360) + 360) % 360
      update(el.id, { rot: a })
    }
    const up = (): void => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up) }
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up)
  }
  const rotatable = el.kind !== 'connector' && el.kind !== 'stroke' && el.kind !== 'pool'
  // Stacking goes through a CSS variable, not an inline z-index: the drag hook writes inline z-index itself while
  // carrying and clears it afterwards, which would wipe out (or go stale against) a value set here.
  return (
    <div ref={drag.ref} data-rel-id={el.id} className={`freeform-el wb-el ${className ?? ''} ${selected ? 'is-selected' : ''} ${picked ? 'is-picked' : ''} ${resize && el.dw ? 'has-size' : ''}`}
      style={{ ...drag.style, left: el.x, top: el.y, '--z': el.z ?? 0, ...(el.rot ? { rotate: `${el.rot}deg` } : {}),
        ...(resize && el.dw ? { width: el.dw, maxWidth: 'none' } : {}), ...(resize === 'both' && el.dh ? { minHeight: el.dh, '--dh': `${el.dh}px` } : {}) } as React.CSSProperties} {...drag.handlers}>
      {children}
      {resize && selected && (resize === 'width' ? CORNERS : DIRS).map((d) =>
        <span key={d} className="wb-resize" role="slider" aria-label="Drag to resize" style={handlePos(d)} onPointerDown={startResize(d)} />)}
      {rotatable && selected && <span className="wb-rotate" role="slider" aria-label="Drag to rotate (Shift snaps to 15°)" aria-valuenow={el.rot ?? 0} onPointerDown={startRotate} />}
      <PeerMark id={el.id} />
    </div>
  )
}
