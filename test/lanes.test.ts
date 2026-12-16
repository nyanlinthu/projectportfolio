import assert from 'node:assert/strict'
import { applyLaneEdit, childMap, laneAt, laneLayout, laneNames, UNSORTED } from '../src/lib/board'
import type { BoardNode } from '../src/types'

const mk = (id: string, parentId: string | undefined, extra: Partial<BoardNode> = {}): BoardNode =>
  ({ id, kind: parentId ? 'project' : 'portfolio', title: id, x: 0, y: 0, weight: 1, after: [], createdAt: 1, updatedAt: 1, parentId, ...extra } as BoardNode)
const base = (): Record<string, BoardNode> => {
  const n = [mk('root', undefined, { lanes: ['Esports', 'PM'] }), mk('a', 'root', { lane: 'Esports', x: 10 }), mk('b', 'root', { lane: 'PM', x: 20 }),
    mk('c', 'root', { lane: 'PM', x: 5 }), mk('d', 'root', { x: 1 })]
  return Object.fromEntries(n.map((x) => [x.id, x]))
}
let nodes = base()
const kids = (): ReturnType<typeof childMap> => childMap(nodes)
const apply = (e: Parameters<typeof applyLaneEdit>[3]): string | undefined => { const r = applyLaneEdit(nodes, 'root', kids(), e); if (!r.error) nodes = r.nodes; return r.error }

// names: listed lanes, then Unsorted because card d has none
assert.deepEqual(laneNames(nodes.root, kids()), ['Esports', 'PM', UNSORTED])
// add: trimmed, unique (ignoring case), never "Unsorted", never empty
assert.equal(apply({ type: 'add', name: '  Ops  ' }), undefined)
assert.deepEqual(nodes.root.lanes, ['Esports', 'PM', 'Ops'])
assert.ok(apply({ type: 'add', name: 'esports' }))
assert.ok(apply({ type: 'add', name: 'unsorted' }))
assert.ok(apply({ type: 'add', name: '   ' }))
// move
assert.equal(apply({ type: 'move', name: 'Ops', by: -1 }), undefined)
assert.deepEqual(nodes.root.lanes, ['Esports', 'Ops', 'PM'])
apply({ type: 'move', name: 'Esports', by: -1 }) // already first: no change, no error
assert.deepEqual(nodes.root.lanes, ['Esports', 'Ops', 'PM'])
// rename carries the cards; clashing names are refused
assert.equal(apply({ type: 'rename', from: 'PM', to: 'Project management' }), undefined)
assert.equal(nodes.b.lane, 'Project management'); assert.equal(nodes.c.lane, 'Project management')
assert.ok(apply({ type: 'rename', from: 'Ops', to: 'ESPORTS' }))
// remove: cards go to Unsorted, none deleted
assert.equal(apply({ type: 'remove', name: 'Project management' }), undefined)
assert.equal(nodes.b.lane, undefined); assert.equal(nodes.c.lane, undefined)
assert.equal(Object.keys(nodes).length, 5)
assert.deepEqual(laneNames(nodes.root, kids()), ['Esports', 'Ops', UNSORTED])
// a card naming a lane the parent does not list still gets a lane (nothing is lost)
nodes.a = { ...nodes.a, lane: 'Ghost' }
assert.deepEqual(laneNames(nodes.root, kids()), ['Esports', 'Ops', 'Ghost', UNSORTED])
nodes.a = { ...nodes.a, lane: 'Esports' }

// rows: lanes stack downward, cards sit inside their own band, an empty lane still has a band
const r = laneLayout(nodes.root, kids(), 5, 'rows')
const band = (name: string) => r.bands.find((b) => b.name === name)!
assert.ok(band('Ops').count === 0 && band('Ops').bottom > band('Ops').top)
assert.ok(band('Esports').top < band('Ops').top && band('Ops').top < band(UNSORTED).top)
const inside = (id: string, name: string): boolean => r.pos[id].y >= band(name).top && r.pos[id].y <= band(name).bottom
assert.ok(inside('a', 'Esports') && inside('d', UNSORTED))
assert.equal(laneAt(r.bands, 'rows', 0, (band('Ops').top + band('Ops').bottom) / 2), 'Ops')
assert.equal(laneAt(r.bands, 'rows', 0, -5000), 'Esports') // far outside: nearest lane
// cols: lanes sit side by side, every card in its own column
const c = laneLayout(nodes.root, kids(), 5, 'cols')
const col = (name: string) => c.bands.find((b) => b.name === name)!
assert.ok(col('Esports').right <= col('Ops').left + 1 && col('Ops').right <= col(UNSORTED).left + 1)
assert.ok(c.pos.a.x >= col("Esports").left && c.pos.a.x + 190 <= col("Esports").right + 24)
assert.equal(laneAt(c.bands, 'cols', c.pos.d.x + 95, 400), UNSORTED)
console.log('all lane tests passed')

// ---- a project's priority and its swimlane are one choice -------------------------------------------------------
{
  const { priorityLaneSync, PRIORITY_LANES } = await import('../src/lib/board')
  const ns: Record<string, BoardNode> = { root: mk('root', undefined, { lanes: ['Esports'] }), p: mk('p', 'root'), q: mk('q', 'root', { lane: 'Plan', priority: 'plan' }) }
  // setting a priority moves it into that lane and puts the four priority lanes first, keeping the others
  const a = priorityLaneSync(ns, 'p', { priority: 'urgent' })
  assert.equal(a.p.lane, PRIORITY_LANES[0])
  assert.deepEqual(a.root.lanes, [...PRIORITY_LANES, 'Esports'])
  // clearing it takes it out of the priority lane
  assert.deepEqual(priorityLaneSync(ns, 'q', { priority: undefined }), { q: { lane: undefined } })
  // dropping into a priority lane sets the priority; into another lane clears it
  assert.deepEqual(priorityLaneSync(ns, 'p', { lane: 'Defer' }), { p: { priority: 'defer' } })
  assert.deepEqual(priorityLaneSync(ns, 'q', { lane: 'Esports' }), { q: { priority: undefined } })
  // Done is the fifth lane and keeps the priority; priority lanes carry the matrix colours
  assert.equal(PRIORITY_LANES.at(-1), 'Done')
  assert.deepEqual(priorityLaneSync(ns, 'q', { lane: 'Done' }), {})
  // tasks are untouched
  assert.deepEqual(priorityLaneSync({ ...ns, t: { ...mk('t', 'p'), kind: 'task' } as BoardNode }, 't', { priority: 'urgent' }), {})
}
console.log('lanes priority sync ok')

// ---- timeline sections follow the priority lanes ----------------------------------------------------------------
{
  const { prioritySections, timelineRows } = await import('../src/lib/views')
  const { deriveBoard, childMap: cm } = await import('../src/lib/board')
  const root = { ...mk('root', undefined), kind: 'portfolio' } as BoardNode
  const ps = [mk('a', 'root'), mk('b', 'root', { lane: 'Defer', priority: 'defer' }), mk('c', 'root', { lane: 'Urgent · must do', priority: 'urgent' }), mk('d', 'root', { lane: 'Done' })]
  // no priorities anywhere: no sections
  assert.equal(prioritySections([mk('x', 'root')]), null)
  // lane order, Not sorted last, empty lanes left out
  assert.deepEqual(prioritySections(ps)!.map((s) => [s.name, s.items.map((i) => i.id).join()]), [['Urgent · must do', 'c'], ['Defer', 'b'], ['Done', 'd'], ['Not sorted', 'a']])
  const nodes = Object.fromEntries([root, ...ps].map((n) => [n.id, n]))
  const board = deriveBoard(nodes)
  // a folded section keeps its header and hides its projects; headers sit before the rows they lead
  const r = timelineRows(root, cm(nodes), board, new Set(), new Set(['Done']))
  assert.deepEqual(r.rows.map((x) => x.node.id), ['c', 'b', 'a'])
  assert.deepEqual(r.heads.map((h) => [h.name, h.at, h.open]), [['Urgent · must do', 0, true], ['Defer', 1, true], ['Done', 2, false], ['Not sorted', 2, true]])
}
console.log('timeline sections ok')

// ---- a project whose tasks are all done sits in Done by itself ----------------------------------------------------
{
  const { laneOf, laneNames, childMap: cm } = await import('../src/lib/board')
  const t = (id: string, parentId: string, status: string): BoardNode => ({ ...mk(id, parentId), kind: 'task', status } as BoardNode)
  const ns: Record<string, BoardNode> = { root: mk('root', undefined, { lanes: ['Urgent · must do'] }), p: mk('p', 'root', { lane: 'Urgent · must do', priority: 'urgent' }),
    m: { ...mk('m', 'p'), kind: 'milestone' } as BoardNode, a: t('a', 'm', 'done'), b: t('b', 'm', 'doing'), e: mk('e', 'root') }
  assert.equal(laneOf(ns.p, cm(ns)), 'Urgent · must do')
  ns.b = { ...ns.b, status: 'done' }
  assert.equal(laneOf(ns.p, cm(ns)), 'Done') // all done: Done, priority untouched
  assert.ok(laneNames(ns.root, cm(ns)).includes('Done'))
  assert.equal(laneOf(ns.e, cm(ns)), undefined) // a project with no tasks is not "done"
}
console.log('auto done ok')
