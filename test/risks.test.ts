import assert from 'node:assert/strict'
import { isRiskRegister, openRisks, riskSignals, risksByTask } from '../src/lib/risks'
import type { BoardNode, TableEl } from '../src/types'

const task = (id: string, extra: Partial<BoardNode> = {}): BoardNode => ({ id, kind: 'task', title: id, parentId: 'm', x: 0, y: 0, weight: 1, after: [], createdAt: 1, updatedAt: 1, status: 'backlog', ...extra } as BoardNode)
const nodes = Object.fromEntries([task('a', { end: '2026-11-30' }), task('b', { start: '2026-11-20', end: '2026-12-09' }), task('e', { start: '2026-11-28', end: '2026-12-20' }), task('c', { status: 'done', end: '2026-11-01' }), task('d', { start: '2026-12-30', end: '2027-01-02' })].map((n) => [n.id, n]))
const cols = ['Risk', 'Probability', 'Impact', 'Trigger to watch', 'If it happens', 'Status', 'Mitigation task', 'Affects'].map((name, i) => ({ id: `c${i}`, name, type: i >= 6 ? 'link' : i === 5 ? 'status' : 'text' })) as TableEl['columns']
const row = (id: string, v: string[]) => ({ id, cells: Object.fromEntries(v.map((x, i) => [`c${i}`, x])) })
const t: TableEl = { id: 't', kind: 'table', scopeId: 'p', x: 0, y: 0, title: 'Risk register', columns: cols, rows: [
  row('r1', ['Coach leaves', 'High', 'High', 'Resignation talk', 'Backup coach', 'Watching', 'a', '']),
  row('r2', ['Venue lost', 'Medium', 'High', '', '', 'Watching', 'b, d e', 'c']),
  row('r3', ['Old one', 'Low', 'High', '', '', 'Closed', 'a', '']),
  row('r4', ['Low impact', 'Low', 'Low', '', '', 'Watching', 'a', '']),
] }
assert.ok(isRiskRegister(t))
assert.ok(!isRiskRegister({ ...t, title: 'Budget' }))
assert.equal(openRisks([t]).length, 3, 'closed row left out')
const by = risksByTask([t], nodes)
assert.deepEqual([...by.keys()].sort(), ['a', 'b', 'c', 'd', 'e'])
assert.equal(by.get('a')!.length, 2)
assert.equal(openRisks([t])[0].response, 'Backup coach', '"If it happens" is the contingency')
const sig = riskSignals([t], nodes, '2026-12-02')
// a: overdue; b: started 12 days ago, still backlog; e: 4 days past start (not yet); d: future; low-impact r4 and closed r3 ignored
assert.deepEqual(sig.map((s) => [s.risk.rowId, s.task.id, s.why]), [['r1', 'a', 'overdue'], ['r2', 'b', 'not started']])
console.log('risks ok')
