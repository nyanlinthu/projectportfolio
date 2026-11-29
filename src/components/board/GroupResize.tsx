import { useLayoutEffect, useState } from 'react'
import { domOf, usePicked } from '@/store/usePicked'
import { useBoardStore } from '@/store/useBoardStore'
import { useElementStore } from '@/store/useElementStore'

/** Where the board is on screen, so DOM rectangles can be turned into board coordinates. */
export interface BoardView { zoom: number; pan: { x: number; y: number }; left: number; top: number }
type Box = { x: number; y: number; w: number; h: number }
type Dir = 'n' | 'e' | 's' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
const DIRS: Dir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const SIZED = new Set(['text', 'sticky', 'shape', 'page'])

const rectOf = (id: string, v: BoardView): Box | null => {
  const el = domOf(id)
  if (!el) return null
  const r = el.getBoundingClientRect()
  return { x: (r.left - v.left - v.pan.x) / v.zoom, y: (r.top - v.top - v.pan.y) / v.zoom, w: r.width / v.zoom, h: r.height / v.zoom }
}

/**
 * draw.io-style box around a multi-selection. Dragging a handle scales everything picked: positions stretch about
 * the opposite side, and what can change size (images, text, stickies, shapes, pages, swimlane boards) does.
 * Cards and the rest keep their size and only travel.
 */
export default function GroupResize({ getView, tick }: { getView: () => BoardView | null; tick: unknown }): JSX.Element | null {
  const ids = usePicked((s) => s.ids)
  const [box, setBox] = useState<Box | null>(null)
  useLayoutEffect(() => {
    // re-measure every frame while a multi-selection exists, so the box follows a drag (items move in the DOM
    // before the stores settle); setBox bails out when nothing changed, so idle frames don't re-render
    let raf = 0
    const measure = (): void => {
      const v = getView()
      const rs = v && ids.length >= 2 ? ids.map((id) => rectOf(id, v)).filter((r): r is Box => !!r) : []
      if (rs.length < 2) setBox(null)
      else {
        const x = Math.min(...rs.map((r) => r.x)), y = Math.min(...rs.map((r) => r.y))
        const next = { x, y, w: Math.max(...rs.map((r) => r.x + r.w)) - x, h: Math.max(...rs.map((r) => r.y + r.h)) - y }
        setBox((b) => (b && b.x === next.x && b.y === next.y && b.w === next.w && b.h === next.h ? b : next))
      }
      if (ids.length >= 2) raf = requestAnimationFrame(measure)
    }
    measure()
    return () => cancelAnimationFrame(raf)
  }, [ids, tick, getView])
  if (!box) return null

  const start = (dir: Dir) => (e: React.PointerEvent<HTMLSpanElement>): void => {
    const v = getView()
    if (!v) return
    e.stopPropagation(); e.preventDefault()
    const handle = e.currentTarget
    handle.setPointerCapture(e.pointerId)
    const bs = useBoardStore.getState(), es = useElementStore.getState()
    // snapshot: where each thing is (stored), where it is drawn (board space), and how big
    const snap = ids.flatMap((id) => {
      const r = rectOf(id, v)
      const node = bs.nodes[id], el = es.elements.find((x) => x.id === id)
      if (!r || (!node && (!el || el.kind === 'connector' || el.kind === 'stroke'))) return []
      return [{ id, r, sx: node?.x ?? el!.x, sy: node?.y ?? el!.y, kind: el?.kind, isNode: !!node }]
    })
    const b0 = box, px = e.clientX, py = e.clientY
    const east = dir.includes('e'), west = dir.includes('w'), south = dir.includes('s'), north = dir.includes('n')
    const move = (ev: PointerEvent): void => {
      const dx = (ev.clientX - px) / v.zoom, dy = (ev.clientY - py) / v.zoom
      const nw = east ? Math.max(40, b0.w + dx) : west ? Math.max(40, b0.w - dx) : b0.w
      const nh = south ? Math.max(30, b0.h + dy) : north ? Math.max(30, b0.h - dy) : b0.h
      const scx = nw / b0.w, scy = nh / b0.h
      const ox = west ? b0.x + b0.w : b0.x, oy = north ? b0.y + b0.h : b0.y // the fixed side
      for (const s of snap) {
        // stretch the item's drawn top-left (and far side) about the fixed side, then move its stored position by the same delta
        const nx = ox + (s.r.x - ox) * scx, ny = oy + (s.r.y - oy) * scy
        const x = Math.round(s.sx + (nx - s.r.x)), y = Math.round(s.sy + (ny - s.r.y))
        if (s.isNode) { useBoardStore.getState().moveNode(s.id, x, y); continue }
        const patch: Record<string, number> = { x, y }
        if (s.kind === 'image') patch.dw = Math.max(20, Math.round(s.r.w * scx))
        else if (s.kind && SIZED.has(s.kind)) { patch.dw = Math.max(40, Math.round(s.r.w * scx)); patch.dh = Math.max(30, Math.round(s.r.h * scy)) }
        else if (s.kind === 'pool') { patch.w = Math.max(360, Math.round(s.r.w * scx)); patch.h = Math.max(220, Math.round(s.r.h * scy)) }
        useElementStore.getState().update(s.id, patch)
      }
    }
    const up = (): void => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up) }
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up)
  }

  const pos = (d: Dir): React.CSSProperties => ({
    left: d.includes('w') ? 0 : d.includes('e') ? '100%' : '50%', top: d.includes('n') ? 0 : d.includes('s') ? '100%' : '50%',
    cursor: d === 'n' || d === 's' ? 'ns-resize' : d === 'e' || d === 'w' ? 'ew-resize' : d === 'nw' || d === 'se' ? 'nwse-resize' : 'nesw-resize',
  })
  return (
    <div className="wb-group" style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
      {DIRS.map((d) => <span key={d} className="wb-group-h" style={pos(d)} onPointerDown={start(d)} />)}
    </div>
  )
}
