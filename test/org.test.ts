import assert from 'node:assert/strict'
import { orgTree, raciCheck } from '../src/lib/org'
import type { BoardNode, TableColumn, TableRow } from '../src/types'

const cols = (names: string[]): TableColumn[] => names.map((name, i) => ({ id: 'c' + i, name, type: 'text' }))
const row = (id: string, cells: string[]): TableRow => ({ id, cells: Object.fromEntries(cells.map((v, i) => ['c' + i, v])) } as TableRow)

// org: tree, several roots, a loop (x↔y), a dangling parent, a self-reference, an empty row
const org = orgTree({ id: 'T', columns: cols(['Role', 'Person', 'Reports to']), rows: [
  row('dir', ['Director', '', '']), row('head', ['Head', '', 'T:dir']), row('coach', ['Coach', '', 'T:head']),
  row('scout', ['Scout', '', 'T:head T:dir']), row('x', ['X', '', 'T:y']), row('y', ['Y', '', 'T:x']),
  row('lost', ['Lost', '', 'OTHER:z']), row('self', ['Self', '', 'T:self']), row('blank', ['', '', 'T:dir']),
] })
const shape = (n: { role: string; children: { role: string; children: unknown[] }[] }): unknown => [n.role, n.children.map((c) => shape(c as never))]
assert.deepEqual(org.roots.map((r) => shape(r)), [['Director', [['Head', [['Coach', []], ['Scout', []]]]]], ['X', [['Y', []]]], ['Lost', []], ['Self', []]])
assert.equal(org.cycles, 1)
assert.equal(org.dangling, 2) // Lost (other table) and Self (only itself)

// raci
const mk = (id: string, kind: BoardNode['kind'], parentId?: string): BoardNode =>
  ({ id, kind, title: id, x: 0, y: 0, weight: 1, after: [], createdAt: 1, updatedAt: 1, parentId } as BoardNode)
const nodes = Object.fromEntries([mk('P', 'project'), mk('M1', 'milestone', 'P'), mk('t', 'task', 'M1'), mk('M2', 'milestone', 'P'), mk('M3', 'milestone', 'P')].map((n) => [n.id, n]))
const rc = raciCheck({ id: 'R', columns: cols(['Deliverable / activity', 'Responsible', 'Accountable', 'Consulted', 'Informed', 'Work']), rows: [
  row('a', ['Terms', 'Legal', 'Director', '', '', 'M1']), row('b', ['Sale', 'Scout', 'Director, Head', '', '', '']),
  row('c', ['Intake', '', '', '', '', 'P']), row('d', ['Ads', 'Ops', 'Director', '', '', '']),
  row('e', ['Kit', 'Ops', 'Director', '', '', '']), row('f', ['Venue', 'Ops', 'Director', '', '', '']), row('g', ['', '', '', '', '', 'M2']),
] }, 'P', nodes)
assert.deepEqual(rc.rows.map((r) => [r.rowId, r.issues]), [['a', []], ['b', ['2 Accountables (needs one)']], ['c', ['No Accountable', 'No Responsible']], ['d', []], ['e', []], ['f', []]])
assert.equal(rc.bad, 2)
assert.deepEqual(rc.overloaded, [{ name: 'Director', count: 5 }]) // limit = max(3, ceil(6 × 0.5)) = 3
assert.deepEqual(rc.uncovered.map((n) => n.id), []) // row c links the project, which covers every milestone
const rc2 = raciCheck({ id: 'R', columns: cols(['Deliverable / activity', 'Responsible', 'Accountable', 'Work']), rows: [row('a', ['Terms', 'L', 'D', 't M2'])] }, 'P', nodes)
assert.deepEqual(rc2.uncovered.map((n) => n.id), ['M1', 'M3']) // linking a task under M1 does not cover M1
console.log('org ok')
