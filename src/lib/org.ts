import { splitLinks, splitMulti } from '@/lib/links'
import { BoardNode, TableColumn, TableRow } from '@/types'

// Org chart and RACI checks, read from the plan tables themselves (pmkit 'orgchart' and 'raci'). Pure, so the
// drawing always matches what was typed and both are covered by npm test.

type Table = { id: string; columns: TableColumn[]; rows: TableRow[] }
const colOf = (t: Table, name: string): string | undefined => t.columns.find((c) => c.name === name)?.id

export interface OrgNode { rowId: string; role: string; person: string; team: string; kind: string; phase: string; children: OrgNode[] }
export interface OrgTree { roots: OrgNode[]; /** rows whose "Reports to" loops back on itself; drawn as roots */ cycles: number; /** pointed at something that is not a row of this chart */ dangling: number }

/** "Reports to" holds another row's search key (`tableId:rowId`). The first one that is a row here is the parent. */
export function orgTree(t: Table): OrgTree {
  const role = colOf(t, 'Role'), person = colOf(t, 'Person'), rep = colOf(t, 'Reports to'), team = colOf(t, 'Team'), kind = colOf(t, 'Kind'), phase = colOf(t, 'Phase')
  const rows = t.rows.filter((r) => role && r.cells[role]?.trim())
  const ids = new Set(rows.map((r) => r.id))
  const parent = new Map<string, string>()
  let dangling = 0
  for (const r of rows) {
    const keys = splitLinks(rep ? r.cells[rep] : '')
    const p = keys.map((k) => (k.startsWith(`${t.id}:`) ? k.slice(t.id.length + 1) : '')).find((id) => id && ids.has(id) && id !== r.id)
    if (p) parent.set(r.id, p)
    else if (keys.length) dangling++
  }
  // break loops: a row whose chain of managers comes back to it becomes a root
  let cycles = 0
  for (const r of rows) {
    const seen = new Set<string>([r.id])
    for (let c = parent.get(r.id); c; c = parent.get(c)) {
      if (seen.has(c)) { parent.delete(r.id); cycles++; break }
      seen.add(c)
    }
  }
  const node = new Map<string, OrgNode>(rows.map((r) => [r.id, {
    rowId: r.id, role: r.cells[role!].trim(), person: (person && r.cells[person]) || '', team: (team && r.cells[team]) || '',
    kind: (kind && r.cells[kind]) || '', phase: (phase && r.cells[phase]) || '', children: [],
  }]))
  const roots: OrgNode[] = []
  for (const r of rows) { const p = parent.get(r.id); (p ? node.get(p)!.children : roots).push(node.get(r.id)!) }
  return { roots, cycles, dangling }
}

export interface RaciRow { rowId: string; title: string; issues: string[] }
export interface RaciCheck { rows: RaciRow[]; bad: number; overloaded: { name: string; count: number }[]; uncovered: BoardNode[] }

/**
 * One Accountable and at least one Responsible per row is the RACI rule. Also: people who are Accountable for too
 * much, and milestones of the project that no row points at, directly or through a task under them.
 */
export function raciCheck(t: Table, projectId: string, nodes: Record<string, BoardNode>): RaciCheck {
  const what = colOf(t, 'Deliverable / activity'), R = colOf(t, 'Responsible'), A = colOf(t, 'Accountable'), work = colOf(t, 'Work')
  const linked = new Set<string>()
  const aCount = new Map<string, number>()
  const rows: RaciRow[] = []
  for (const r of t.rows) {
    const title = (what && r.cells[what]?.trim()) || ''
    if (!title) continue
    splitLinks(work ? r.cells[work] : '').forEach((k) => linked.add(k))
    const as = splitMulti(A ? r.cells[A] : ''), rs = splitMulti(R ? r.cells[R] : '')
    as.forEach((a) => aCount.set(a, (aCount.get(a) ?? 0) + 1))
    const issues = [!as.length && 'No Accountable', as.length > 1 && `${as.length} Accountables (needs one)`, !rs.length && 'No Responsible'].filter(Boolean) as string[]
    rows.push({ rowId: r.id, title, issues })
  }
  const limit = Math.max(3, Math.ceil(rows.length * 0.5))
  const overloaded = [...aCount].filter(([, n]) => n > limit).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  // a milestone is covered when a row links it, something above it, or anything under it
  const covered = new Set<string>()
  for (const k of linked) for (let c: BoardNode | undefined = nodes[k]; c; c = c.parentId ? nodes[c.parentId] : undefined) covered.add(c.id)
  const above = (n: BoardNode): boolean => { for (let c: BoardNode | undefined = n; c; c = c.parentId ? nodes[c.parentId] : undefined) if (linked.has(c.id)) return true; return false }
  const uncovered = Object.values(nodes).filter((n) => n.kind === 'milestone' && n.parentId === projectId && !covered.has(n.id) && !above(n))
  return { rows, bad: rows.filter((r) => r.issues.length).length, overloaded, uncovered }
}
