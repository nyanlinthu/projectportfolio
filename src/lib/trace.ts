import { splitLinks } from '@/lib/links'
import { BoardNode, TableColumn, TableRow } from '@/types'

// Requirements traceability, read from the register itself (pmkit 'requirements'): how far the work each
// requirement links to has got, and the two gaps an RTM exists to catch: requirements nothing delivers, and work
// no requirement asks for. Pure: the caller passes each card's percent from deriveBoard().view, so progress is
// never recomputed here.

export type TraceFlag = 'no-work' | 'not-started' | 'in-progress' | 'ready-to-verify' | 'verified' | 'verified-early'
export interface TraceRow { rowId: string; title: string; priority: string; pct: number; links: number; flag: TraceFlag }
export interface Trace { rows: TraceRow[]; mustGaps: number; untraced: BoardNode[] }

export function traceRequirements(
  table: { columns: TableColumn[]; rows: TableRow[] }, projectId: string,
  nodes: Record<string, BoardNode>, pctOf: (n: BoardNode) => number,
): Trace {
  const col = (name: string): string | undefined => table.columns.find((c) => c.name === name)?.id
  const req = col('Requirement'), pri = col('Priority'), by = col('Delivered by'), ver = col('Verified')
  const covered = new Set<string>()
  const rows: TraceRow[] = []
  for (const r of table.rows) {
    const title = (req && r.cells[req]?.trim()) || ''
    if (!title) continue
    const work = splitLinks(by ? r.cells[by] : '').map((k) => nodes[k]).filter((n): n is BoardNode => !!n)
    work.forEach((n) => covered.add(n.id))
    const pct = work.length ? Math.round(work.reduce((s, n) => s + pctOf(n), 0) / work.length) : 0
    const verified = !!ver && r.cells[ver] === 'true'
    const flag: TraceFlag = verified ? (work.length && pct >= 100 ? 'verified' : 'verified-early')
      : !work.length ? 'no-work' : pct >= 100 ? 'ready-to-verify' : pct > 0 ? 'in-progress' : 'not-started'
    rows.push({ rowId: r.id, title, priority: (pri && r.cells[pri]) || '', pct, links: work.length, flag })
  }
  // Linking a milestone covers the tasks under it. Untraced = leaf tasks in this project with no linked self or ancestor.
  const inProject = (n: BoardNode): boolean => { for (let c: BoardNode | undefined = n; c; c = c.parentId ? nodes[c.parentId] : undefined) if (c.id === projectId) return true; return false }
  const tracedUp = (n: BoardNode): boolean => { for (let c: BoardNode | undefined = n; c && c.id !== projectId; c = c.parentId ? nodes[c.parentId] : undefined) if (covered.has(c.id)) return true; return false }
  const hasKids = new Set(Object.values(nodes).map((n) => n.parentId).filter(Boolean) as string[])
  const untraced = Object.values(nodes).filter((n) => n.kind === 'task' && !hasKids.has(n.id) && inProject(n) && !tracedUp(n))
  const mustGaps = rows.filter((r) => r.priority === 'Must' && r.flag === 'no-work').length
  return { rows, mustGaps, untraced }
}
