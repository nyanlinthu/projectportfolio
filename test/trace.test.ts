import assert from 'node:assert/strict'
import { traceRequirements } from '../src/lib/trace'
import type { BoardNode, TableColumn, TableRow } from '../src/types'

const mk = (id: string, kind: BoardNode['kind'], parentId?: string): BoardNode =>
  ({ id, kind, title: id, x: 0, y: 0, weight: 1, after: [], createdAt: 1, updatedAt: 1, parentId } as BoardNode)
const nodes = Object.fromEntries([mk('P', 'project'), mk('M', 'milestone', 'P'), mk('t1', 'task', 'M'), mk('t2', 'task', 'M'),
  mk('M2', 'milestone', 'P'), mk('t3', 'task', 'M2'), mk('Q', 'project'), mk('q1', 'task', 'Q')].map((n) => [n.id, n]))
const pct: Record<string, number> = { M: 50, t1: 100, t2: 0, t3: 0 }
const columns: TableColumn[] = ['Requirement', 'Priority', 'Delivered by', 'Verified'].map((name, i) => ({ id: 'c' + i, name, type: 'text' }))
const row = (id: string, cells: string[]): TableRow => ({ id, cells: Object.fromEntries(cells.map((v, i) => ['c' + i, v])) } as TableRow)
const t0 = traceRequirements({ columns, rows: [row('z', ['Z', 'Must', 't2', ''])] }, 'P', nodes, (n) => pct[n.id] ?? 0)
assert.equal(t0.rows[0].flag, 'not-started')
const t = traceRequirements({ columns, rows: [
  row('a', ['Login', 'Must', 't1', '']), row('b', ['Export', 'Must', '', '']), row('c', ['Reports', 'Should', 'M gone', 'true']),
  row('d', ['Fast', 'Could', 't1', 'true']), row('e', ['', 'Must', '', '']),
] }, 'P', nodes, (n) => pct[n.id] ?? 0)

assert.deepEqual(t.rows.map((r) => [r.rowId, r.flag, r.pct]), [['a', 'ready-to-verify', 100], ['b', 'no-work', 0], ['c', 'verified-early', 50], ['d', 'verified', 100]])
assert.equal(t.rows[2].links, 1) // dangling key 'gone' ignored
assert.equal(t.mustGaps, 1) // empty row e skipped
assert.deepEqual(t.untraced.map((n) => n.id), ['t3']) // t2 covered via milestone M; q1 is another project
console.log('trace ok')
