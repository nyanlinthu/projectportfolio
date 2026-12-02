import { useContext, useLayoutEffect, useState } from 'react'
import { CANVAS_DRAG_EVENT, CanvasZoomContext } from 'canvas-kit'
import { useElementStore } from '@/store/useElementStore'
import { elbow, pathOf, routeOf, straight, type Box, type Pt } from '@/lib/route'
import { BoardElement, ConnectorEl } from '@/types'

// Arrows between any two things on the board (cards or free-form elements). Unlike canvas-kit's ConnectionLines
// (parent -> child, bottom -> top), these leave and enter on whichever side faces the other end, carry an
// arrowhead and an optional label, and can be tapped. Endpoints are measured from the DOM (`data-rel-id`) on the
// same drag pulse canvas-kit emits, so an arrow follows whatever is being dragged.

function boxOf(id: string, zoom: number): Box | null {
  const el = document.querySelector(`[data-rel-id="${id}"]`)
  const inner = el?.closest('.canvas-inner')
  if (!el || !inner) return null
  const r = el.getBoundingClientRect(), p = inner.getBoundingClientRect(), z = zoom || 1
  return { x: (r.left - p.left) / z, y: (r.top - p.top) / z, w: r.width / z, h: r.height / z }
}

interface Line { id: string; d: string; mx: number; my: number; label?: string; elbow: boolean; axis: 'x' | 'y' }

interface RelationLinesProps {
  relations: ConnectorEl[]
  /** what is on the board: decides whether an arrow without a style of its own is an elbow (both ends on one swimlane board) */
  elements: BoardElement[]
  editable?: boolean
  /** changes whenever anything moves, to trigger a re-measure */
  tick: unknown
  selectedId: string | null
  onSelect: (id: string) => void
}

export default function RelationLines({ relations, elements, tick, selectedId, onSelect, editable }: RelationLinesProps): JSX.Element | null {
  const zoomRef = useContext(CanvasZoomContext)
  const [lines, setLines] = useState<Line[]>([])

  useLayoutEffect(() => {
    const compute = (): void => {
      const next: Line[] = []
      for (const r of relations) {
        const a = boxOf(r.fromId, zoomRef.current), b = boxOf(r.toId, zoomRef.current)
        if (!a || !b) continue
        const isElbow = routeOf(r, elements) === 'orthogonal'
        const rt = isElbow ? elbow(a, b, r.waypoints?.[0]) : straight(a, b)
        next.push({ id: r.id, d: pathOf(rt.points), mx: rt.handle.x, my: rt.handle.y, label: r.label, elbow: isElbow, axis: rt.axis })
      }
      setLines(next)
    }
    const raf = requestAnimationFrame(compute)
    window.addEventListener(CANVAS_DRAG_EVENT, compute)
    return () => { cancelAnimationFrame(raf); window.removeEventListener(CANVAS_DRAG_EVENT, compute) }
  }, [relations, elements, tick, zoomRef])

  // Dragging the dot on an elbow's middle segment moves that segment (draw.io's waypoint); stored on release.
  const [drag, setDrag] = useState<{ id: string; at: Pt } | null>(null)
  const startDrag = (l: Line) => (e: React.PointerEvent<SVGCircleElement>): void => {
    e.stopPropagation(); e.preventDefault()
    const inner = (e.currentTarget.closest('.canvas-inner') as HTMLElement | null)
    if (!inner) return
    const h = e.currentTarget
    try { h.setPointerCapture(e.pointerId) } catch { /* moves still arrive */ }
    const toBoard = (ev: PointerEvent): Pt => { const p = inner.getBoundingClientRect(), z = zoomRef.current || 1; return { x: Math.round((ev.clientX - p.left) / z), y: Math.round((ev.clientY - p.top) / z) } }
    let last: Pt | null = null
    const move = (ev: PointerEvent): void => { last = toBoard(ev); setDrag({ id: l.id, at: last }) }
    const up = (): void => {
      h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up)
      if (last) useElementStore.getState().update(l.id, { waypoints: [last] })
      setDrag(null)
    }
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up)
  }
  // while dragging, redraw that one arrow through the pointer
  const shown = drag ? lines.map((l) => {
    if (l.id !== drag.id) return l
    const r = relations.find((x) => x.id === l.id), a = r && boxOf(r.fromId, zoomRef.current), b = r && boxOf(r.toId, zoomRef.current)
    if (!a || !b) return l
    const rt = elbow(a, b, drag.at)
    return { ...l, d: pathOf(rt.points), mx: rt.handle.x, my: rt.handle.y }
  }) : lines

  if (!shown.length) return null
  return (
    <svg className="wb-relations">
      <defs>
        {(['#F5EFE2', '#C9A64B'] as const).map((c, i) => (
          <marker key={c} id={`wb-arrow-${i}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill={c} />
          </marker>
        ))}
      </defs>
      {shown.map((l) => {
        const on = l.id === selectedId
        return (
          <g key={l.id}>
            <path d={l.d} fill="none" stroke={on ? '#C9A64B' : '#F5EFE2'} strokeWidth={on ? 2.5 : 1.75} markerEnd={`url(#wb-arrow-${on ? 1 : 0})`} />
            {/* fat invisible line: the thing a finger actually hits. `freeform-el` stops the board panning. */}
            <path d={l.d} className="freeform-el wb-relation-hit" fill="none" stroke="transparent" strokeWidth={22}
              onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onSelect(l.id) }} />
            {on && editable && l.elbow && <circle className="freeform-el wb-relation-handle" cx={l.mx} cy={l.my} r={7} data-axis={l.axis}
              aria-label="Drag to move this part of the arrow" onPointerDown={startDrag(l)} />}
            {l.label && <text x={l.mx} y={l.my} className="wb-relation-label" textAnchor="middle" dominantBaseline="middle">{l.label}</text>}
          </g>
        )
      })}
    </svg>
  )
}
