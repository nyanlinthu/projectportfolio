import assert from 'node:assert/strict'
import { diagramProblems, findLoops, project } from '../src/lib/diagram'
import type { LoopLink, LoopVar } from '../src/types'

// the YG academy causal loop diagram: exactly four elementary loops, two reinforcing and two balancing
const V = (id: string): LoopVar => ({ id, name: id, x: 0, y: 0 })
const vars = ['q', 'v', 'sp', 'pr', 'g', 'pro', 'sav', 'po', 'sch', 'par'].map(V)
let n = 0
const L = (from: string, to: string, sign: '+' | '-' = '+'): LoopLink => ({ id: 'l' + n++, from, to, sign })
const links = [L('q', 'v'), L('v', 'sp'), L('sp', 'pr'), L('pr', 'q'), L('q', 'g'), L('g', 'pro'), L('pro', 'sav'), L('sav', 'pr'),
  L('v', 'po'), L('po', 'g', '-'), L('pro', 'sch'), L('sch', 'par'), L('par', 'g', '-')]
const { loops, capped } = findLoops(vars, links, { 'pr>q>v>sp': 'Attention' })
assert.equal(capped, false)
assert.deepEqual(loops.map((l) => [l.key, l.kind, l.label]), [
  ['g>pro>sav>pr>q', 'R', 'R1'],
  ['g>pro>sav>pr>q>v>po', 'B', 'B1'],
  ['g>pro>sch>par', 'B', 'B2'],
  ['pr>q>v>sp', 'R', 'R2'],
])
assert.equal(loops[3].name, 'Attention')
// stable: a new loop elsewhere never renumbers an R1 that sorts before it, and names stay keyed
const more = findLoops([...vars, V('z')], [...links, L('z', 'q'), L('q', 'z')], { 'pr>q>v>sp': 'Attention' }).loops
assert.equal(more.find((l) => l.key === 'g>pro>sav>pr>q')!.label, 'R1')
assert.equal(more.find((l) => l.key === 'pr>q>v>sp')!.name, 'Attention')
// links to missing variables and self-links are ignored; parallel links of opposite sign give two loops
assert.equal(findLoops([V('a'), V('b')], [L('a', 'a'), L('a', 'gone'), L('a', 'b'), L('b', 'a'), L('b', 'a', '-')]).loops.map((l) => l.kind).join(), 'R,B')
// cap: a complete graph on 7 nodes has far more than 10 cycles
const k7 = 'abcdefg'.split('').map(V)
const dense = k7.flatMap((a) => k7.filter((b) => b.id !== a.id).map((b) => L(a.id, b.id)))
const c = findLoops(k7, dense, {}, 10)
assert.equal(c.loops.length, 10); assert.equal(c.capped, true)

// projection: front view keeps x and flips y; a quarter turn moves z onto x; nearer things are bigger
const f = project({ x: 2, y: 3, z: 0 }, 0, 0)
assert.ok(Math.abs(f.x - 2) < 1e-9 && Math.abs(f.y + 3) < 1e-9 && f.scale === 1)
const q = project({ x: 0, y: 0, z: 5 }, Math.PI / 2, 0)
assert.ok(Math.abs(q.x - 5) < 1e-9 && Math.abs(q.depth) < 1e-9)
assert.ok(project({ x: 0, y: 0, z: 5 }, 0, 0).scale > project({ x: 0, y: 0, z: -5 }, 0, 0).scale)

// validation
assert.deepEqual(diagramProblems({ type: 'loops', vars: [V('a')], arrows: [{ id: 'x', from: 'a', to: 'b', sign: '+' }] }), ['link x points at a missing variable'])
assert.deepEqual(diagramProblems({ bones: [{ id: 'b', name: '', causes: [{ id: '', text: 'x' }] }] }), ['cause without an id'])
assert.deepEqual(diagramProblems({ type: 'flow', stages: [{ id: 's', name: 'S', x: 0, y: 0, z: 0 }], pipes: [{ id: 'p', from: 's', to: 's', weight: 1 }] }), [])
console.log('diagram ok')
