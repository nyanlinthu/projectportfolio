import type { BoardElement, PoolEl, ShapeKind } from '@/types'

/** Whether `e` sits on swimlane board `pool` (its top-left corner is inside the board): it moves with the board and goes when the board goes. */
export const isOnPool = (pool: PoolEl, e: BoardElement): boolean =>
  e.id !== pool.id && e.scopeId === pool.scopeId && e.kind !== 'connector' && e.x >= pool.x && e.y >= pool.y && e.x <= pool.x + pool.w && e.y <= pool.y + pool.h


/**
 * Swimlane boards (pools) grow to hold what sits on them. One pure function, `fitPool`, is used by both the app
 * (with box sizes measured from the screen, whenever text or positions change) and `add_workflow` (with sizes
 * estimated from the step text, since the server has no screen). Grow only: a lane never shrinks by itself.
 *
 * The sizes below mirror App.css (.wb-pool-title, .wb-pool-head, .wb-shape*). Change them together.
 */
export const POOL_TITLE_H = 42
/** width of the lane-name column of a horizontal-lane board */
export const POOL_HEAD_W = 150
/** height of the lane-name row of a vertical-lane board */
export const POOL_HEAD_H = 40
/** clear space kept between a step and its lane's edges */
export const LANE_PAD = 18

export interface Box { id: string; x: number; y: number; w: number; h: number }
export interface PoolFit { pool: Partial<Pick<PoolEl, 'w' | 'h' | 'lanes'>>; moves: Record<string, { x: number; y: number }> }

// width, min height, horizontal padding, vertical padding of each flowchart shape (App.css .wb-shape-*)
const SHAPE_BOX: Record<ShapeKind, [number, number, number, number]> = {
  rect: [160, 66, 32, 28], round: [160, 66, 32, 28], diamond: [170, 110, 76, 68], ellipse: [110, 110, 32, 28],
  cylinder: [130, 120, 32, 44], pipe: [220, 60, 66, 28], chevron: [170, 66, 64, 28],
}
const LINE_H = 18.2, CHAR_W = 7.4 // 14px sans at line-height 1.3; average glyph width

/** A flowchart step's size as the app will draw it, worked out from its text (no screen to measure on). */
export function estimateShape(shape: ShapeKind, text: string, dw?: number): { w: number; h: number } {
  const [w0, minH, padX, padY] = SHAPE_BOX[shape] ?? SHAPE_BOX.rect
  const w = dw ?? w0
  const perLine = Math.max(4, Math.floor((w - padX) / CHAR_W))
  const lines = text.split('\n').reduce((n, para) => {
    // word wrap: count lines the way the browser fills them
    let line = 0, count = 1
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const len = Math.min(word.length, perLine)
      if (line && line + 1 + len > perLine) { count++; line = len } else line += (line ? 1 : 0) + len
      if (word.length > perLine) count += Math.ceil(word.length / perLine) - 1
    }
    return n + count
  }, 0)
  return { w, h: Math.max(minH, Math.ceil(lines * LINE_H + padY)) }
}

/** The lanes' bands in board coordinates: [start, end] along the lane axis (y for horizontal lanes, x for vertical). */
export function laneBands(p: Pick<PoolEl, 'x' | 'y' | 'w' | 'h' | 'dir' | 'lanes'>): [number, number][] {
  const rows = p.dir === 'rows'
  const start = rows ? p.y + POOL_TITLE_H : p.x, length = rows ? p.h - POOL_TITLE_H : p.w
  const sizes = p.lanes.map((l) => l.size ?? 1), total = sizes.reduce((a, b) => a + b, 0) || 1
  let at = start
  return sizes.map((s) => { const b: [number, number] = [at, at + (s / total) * length]; at = b[1]; return b })
}

/**
 * What to change so every box on the board sits inside its lane with LANE_PAD around it, and the board reaches past
 * the right-most (bottom-most) one. A box belongs to the lane its centre is in; when a lane grows, the lanes after
 * it and their boxes move along by the same amount, so nothing drifts into a neighbour's lane. Null = it fits.
 */
export function fitPool(p: PoolEl, boxes: Box[]): PoolFit | null {
  const rows = p.dir === 'rows'
  const bands = laneBands(p)
  const along = (b: Box): [number, number] => (rows ? [b.y, b.h] : [b.x, b.w]) // position and size along the lane axis
  const lane = (b: Box): number => {
    const c = along(b)[0] + along(b)[1] / 2
    const i = bands.findIndex(([a, z]) => c >= a && c < z)
    return i >= 0 ? i : c < bands[0][0] ? 0 : bands.length - 1
  }
  const by = bands.map(() => [] as Box[])
  for (const b of boxes) by[lane(b)].push(b)
  const moves: Record<string, { x: number; y: number }> = {}
  let shift = 0, grew = false
  const sizes = bands.map(([a, z], i) => {
    const cur = z - a
    const need = Math.max(0, ...by[i].map((b) => along(b)[1] + 2 * LANE_PAD))
    const size = Math.max(cur, Math.ceil(need))
    const top = a + shift, bottom = top + size
    for (const b of by[i]) {
      const [pos, len] = along(b)
      // carried along by the lanes before it, then kept clear of this lane's edges
      const want = Math.min(Math.max(pos + shift, top + LANE_PAD), bottom - LANE_PAD - len)
      if (Math.round(want) !== Math.round(pos)) moves[b.id] = rows ? { x: b.x, y: Math.round(want) } : { x: Math.round(want), y: b.y }
    }
    if (size > cur + 0.5) grew = true
    shift += size - cur
    return size
  })
  // across the lanes: the board reaches past the farthest box
  const head = rows ? POOL_HEAD_W : POOL_HEAD_H
  const crossEnd = Math.max(0, ...boxes.map((b) => (rows ? b.x + b.w - p.x : b.y + b.h - p.y) + LANE_PAD))
  const cross = Math.max(rows ? p.w : p.h, Math.ceil(crossEnd), head + 2 * LANE_PAD)
  const out: PoolFit = { pool: {}, moves }
  if (grew) {
    out.pool.lanes = p.lanes.map((l, i) => ({ ...l, size: Math.round(sizes[i]) }))
    const total = Math.round(sizes.reduce((a, b) => a + b, 0))
    if (rows) out.pool.h = POOL_TITLE_H + total; else out.pool.w = total
  }
  if (cross > (rows ? p.w : p.h)) { if (rows) out.pool.w = cross; else out.pool.h = cross }
  return Object.keys(out.pool).length || Object.keys(moves).length ? out : null
}
