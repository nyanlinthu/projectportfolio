import { isOnPool } from '@/store/useElementStore'
import type { BoardElement, ConnectorEl } from '@/types'

/**
 * Arrow routing (pure). An arrow is either straight (centre to centre, cut at the box edges) or orthogonal: the
 * draw.io default, horizontal and vertical segments only, leaving and entering on the side midpoints that face each
 * other. An orthogonal arrow has one handle, on its middle segment; dragging it stores a waypoint that fixes where
 * that segment runs (an x for side-to-side arrows, a y for top-to-bottom ones).
 */
export interface Box { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }
export interface Routed { points: Pt[]; handle: Pt; /** which way the handle may be dragged */ axis: 'x' | 'y' }

/** Orthogonal unless set otherwise, when both ends sit on the same swimlane board; straight otherwise. */
export function routeOf(c: ConnectorEl, elements: BoardElement[]): 'orthogonal' | 'straight' {
  if (c.route) return c.route
  const a = elements.find((e) => e.id === c.fromId), b = elements.find((e) => e.id === c.toId)
  if (!a || !b) return 'straight'
  return elements.some((p) => p.kind === 'pool' && isOnPool(p, a) && isOnPool(p, b)) ? 'orthogonal' : 'straight'
}

/** Where the line from a box's centre toward (tx,ty) crosses its edge, plus a gap. */
export function edgePoint(b: Box, tx: number, ty: number, gap: number): Pt {
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2
  const dx = tx - cx, dy = ty - cy
  if (!dx && !dy) return { x: cx, y: cy }
  const k = Math.min(dx ? (b.w / 2 + gap) / Math.abs(dx) : Infinity, dy ? (b.h / 2 + gap) / Math.abs(dy) : Infinity)
  return { x: cx + dx * k, y: cy + dy * k }
}

export function straight(a: Box, b: Box): Routed {
  const s = edgePoint(a, b.x + b.w / 2, b.y + b.h / 2, 2), e = edgePoint(b, a.x + a.w / 2, a.y + a.h / 2, 7)
  return { points: [s, e], handle: { x: (s.x + e.x) / 2, y: (s.y + e.y) / 2 }, axis: 'x' }
}

/** Elbow route from box a to box b; `wp` (a stored waypoint) fixes the middle segment. `endGap` leaves room for the arrowhead. */
export function elbow(a: Box, b: Box, wp?: Pt, startGap = 2, endGap = 7): Routed {
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w))
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h))
  const acx = a.x + a.w / 2, acy = a.y + a.h / 2, bcx = b.x + b.w / 2, bcy = b.y + b.h / 2
  if (gapX >= gapY) { // side to side: H, V, H
    const right = bcx >= acx
    const s = { x: right ? a.x + a.w + startGap : a.x - startGap, y: acy }
    const e = { x: right ? b.x - endGap : b.x + b.w + endGap, y: bcy }
    const mx = wp ? wp.x : (s.x + e.x) / 2
    const points = Math.abs(s.y - e.y) < 0.5 && !wp ? [s, e] : [s, { x: mx, y: s.y }, { x: mx, y: e.y }, e]
    return { points, handle: { x: mx, y: (s.y + e.y) / 2 }, axis: 'x' }
  }
  const down = bcy >= acy // top to bottom: V, H, V
  const s = { x: acx, y: down ? a.y + a.h + startGap : a.y - startGap }
  const e = { x: bcx, y: down ? b.y - endGap : b.y + b.h + endGap }
  const my = wp ? wp.y : (s.y + e.y) / 2
  const points = Math.abs(s.x - e.x) < 0.5 && !wp ? [s, e] : [s, { x: s.x, y: my }, { x: e.x, y: my }, e]
  return { points, handle: { x: (s.x + e.x) / 2, y: my }, axis: 'y' }
}

export const pathOf = (pts: Pt[]): string => pts.map((p, i) => `${i ? 'L' : 'M'} ${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`).join(' ')
