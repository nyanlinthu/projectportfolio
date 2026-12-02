import type { BoardNode } from '@/types'

/**
 * Rescheduling (pure; the store runs it on every planned-date change, so the timeline, the date fields, the in-app
 * AI and the agent tools all move work the same way).
 *
 *  - Moving a card that has work under it (a milestone or sub-milestone bar) by N days moves every dated task
 *    under it by N days.
 *  - Finish-to-start: a task waiting on others (`after`) keeps the gap it had to each of them. Its new start is the
 *    latest of (predecessor's new finish + the gap it had to that predecessor), so it follows a predecessor later
 *    or earlier, but never earlier than another predecessor that still holds it. It keeps its length. This runs on
 *    through the whole chain.
 *  - Done tasks never move (they still hold what waits on them). Actual dates are never touched.
 *
 * `edits` are the planned dates just set by hand. Returns the dates of every OTHER task that moves as a result.
 */
const DAY = 86_400_000
const dayOf = (ymd: string): number => Math.round(Date.parse(`${ymd}T00:00:00Z`) / DAY)
const ymdOf = (d: number): string => new Date(d * DAY).toISOString().slice(0, 10)

export type Dates = { start?: string; end?: string }

export function reschedule(nodes: Record<string, BoardNode>, edits: Record<string, Dates>): Record<string, { start: string; end: string }> {
  const kids = new Map<string, BoardNode[]>()
  for (const n of Object.values(nodes)) if (n.parentId) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n])
  const now = new Map<string, { s: number; e: number }>() // new planned window, in days
  const was = (n: BoardNode): { s: number; e: number } | null => (n.start && n.end ? { s: dayOf(n.start), e: dayOf(n.end) } : null)
  const movable = (n: BoardNode): boolean => n.kind === 'task' && n.status !== 'done' && !!was(n)

  // 1. a moved parent bar carries what is under it (by how far its start moved)
  for (const [id, d] of Object.entries(edits)) {
    const n = nodes[id]
    if (!n || !n.start || !d.start || !(kids.get(id)?.length)) continue
    const by = dayOf(d.start) - dayOf(n.start)
    if (!by) continue
    const walk = (pid: string): void => { for (const c of kids.get(pid) ?? []) {
      if (!(c.id in edits) && movable(c)) { const w = was(c)!; now.set(c.id, { s: w.s + by, e: w.e + by }) }
      walk(c.id)
    } }
    walk(id)
  }
  const finish = (n: BoardNode): number | null => {
    const ed = edits[n.id]
    if (ed?.end) return dayOf(ed.end)
    return now.get(n.id)?.e ?? (n.end ? dayOf(n.end) : null)
  }

  // 2. finish-to-start, in dependency order (a loop is refused when linked; guarded here anyway)
  const succs = new Map<string, BoardNode[]>()
  for (const n of Object.values(nodes)) for (const p of n.after ?? []) succs.set(p, [...(succs.get(p) ?? []), n])
  const queue = [...Object.keys(edits), ...now.keys()]
  const visits = new Map<string, number>()
  while (queue.length) {
    const pid = queue.shift() as string
    for (const s of succs.get(pid) ?? []) {
      if (!movable(s) || s.id in edits) continue
      if ((visits.get(s.id) ?? 0) > Object.keys(nodes).length) continue // a loop: stop rather than spin
      visits.set(s.id, (visits.get(s.id) ?? 0) + 1)
      const w = was(s)!
      let start = -Infinity, any = false
      for (const p of s.after) {
        const pn = nodes[p]
        if (!pn?.end) continue
        const lag = w.s - dayOf(pn.end) // the gap it had to this predecessor
        const f = finish(pn)
        if (f === null) continue
        start = Math.max(start, f + lag); any = true
      }
      if (!any) continue
      const cur = now.get(s.id) ?? w
      // a moved parent may already have carried it; the dependency then decides relative to that
      const base = now.get(s.id) ? Math.max(start, cur.s) : start
      if (base === cur.s && now.has(s.id)) continue
      if (base === w.s && !now.has(s.id)) continue
      now.set(s.id, { s: base, e: base + (w.e - w.s) })
      queue.push(s.id)
    }
  }
  const out: Record<string, { start: string; end: string }> = {}
  for (const [id, d] of now) { const n = nodes[id]; const s = ymdOf(d.s), e = ymdOf(d.e); if (s !== n.start || e !== n.end) out[id] = { start: s, end: e } }
  return out
}
