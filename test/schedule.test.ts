import assert from 'node:assert/strict'
import { reschedule } from '../src/lib/schedule'
import { linkPatch } from '../src/lib/dates'
import type { BoardNode } from '../src/types'

const t = (id: string, start: string, end: string, after: string[] = [], extra: Partial<BoardNode> = {}): BoardNode =>
  ({ id, kind: 'task', title: id, parentId: 'm', x: 0, y: 0, weight: 1, after, createdAt: 1, updatedAt: 1, status: 'backlog', start, end, ...extra } as BoardNode)
const board = (...ns: BoardNode[]): Record<string, BoardNode> => Object.fromEntries([{ id: 'm', kind: 'milestone', title: 'M', parentId: 'p', x: 0, y: 0, weight: 1, after: [], createdAt: 1, updatedAt: 1 } as BoardNode, ...ns].map((n) => [n.id, n]))

// chain a -> b -> c, b starts 2 days after a ends: moving a 3 days later moves b and c 3 days, gaps and lengths kept
let n = board(t('a', '2026-12-01', '2026-12-03'), t('b', '2026-12-06', '2026-12-08', ['a']), t('c', '2026-12-09', '2026-12-09', ['b']))
assert.deepEqual(reschedule(n, { a: { start: '2026-12-04', end: '2026-12-06' } }), { b: { start: '2026-12-09', end: '2026-12-11' }, c: { start: '2026-12-12', end: '2026-12-12' } })
// earlier: a 2 days earlier pulls the chain 2 days earlier
assert.deepEqual(reschedule(n, { a: { start: '2026-11-29', end: '2026-12-01' } }), { b: { start: '2026-12-04', end: '2026-12-06' }, c: { start: '2026-12-07', end: '2026-12-07' } })
// diamond: d waits on b and x; moving b earlier does not pull d past x (x still holds it); moving b later pushes d
n = board(t('b', '2026-12-01', '2026-12-05'), t('x', '2026-12-01', '2026-12-05'), t('d', '2026-12-06', '2026-12-07', ['b', 'x']))
assert.deepEqual(reschedule(n, { b: { start: '2026-11-28', end: '2026-12-02' } }), {})
assert.deepEqual(reschedule(n, { b: { start: '2026-12-03', end: '2026-12-08' } }), { d: { start: '2026-12-09', end: '2026-12-10' } })
// done task pinned (and what waits on it, through it, stays)
n = board(t('a', '2026-12-01', '2026-12-03'), t('b', '2026-12-04', '2026-12-05', ['a'], { status: 'done' }), t('c', '2026-12-06', '2026-12-06', ['b']))
assert.deepEqual(reschedule(n, { a: { start: '2026-12-10', end: '2026-12-12' } }), {})
// parent bar: moving the milestone 7 days moves its dated tasks 7 days (done one stays); successors outside follow
n = board(t('a', '2026-12-01', '2026-12-02'), t('b', '2026-12-03', '2026-12-04', [], { status: 'done' }), t('z', '2026-12-05', '2026-12-05', ['a'], { parentId: 'other' }))
n.m = { ...n.m, start: '2026-12-01', end: '2026-12-04' }
assert.deepEqual(reschedule(n, { m: { start: '2026-12-08', end: '2026-12-11' } }), { a: { start: '2026-12-08', end: '2026-12-09' }, z: { start: '2026-12-12', end: '2026-12-12' } })
// cycles are refused when linking
n = board(t('a', '2026-12-01', '2026-12-02'), t('b', '2026-12-03', '2026-12-04', ['a']))
assert.equal(linkPatch('b', 'a', n), null)
assert.equal(linkPatch('a', 'a', n), null)
console.log('schedule ok')
