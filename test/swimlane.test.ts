import assert from 'node:assert/strict'
import { estimateShape, fitPool, laneBands, LANE_PAD, POOL_TITLE_H } from '../src/lib/swimlane'
import { elbow } from '../src/lib/route'
import type { PoolEl } from '../src/types'

const pool: PoolEl = { id: 'p', kind: 'pool', scopeId: 's', x: 0, y: 0, dir: 'rows', w: 600, h: POOL_TITLE_H + 200, lanes: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] }
assert.deepEqual(laneBands(pool), [[42, 142], [142, 242]])
// a tall step in lane A grows lane A; the step in lane B moves down with its lane; the board widens past the far step
const fit = fitPool(pool, [{ id: 's1', x: 200, y: 60, w: 160, h: 150 }, { id: 's2', x: 700, y: 160, w: 160, h: 66 }])!
assert.equal(fit.pool.lanes![0].size, 150 + 2 * LANE_PAD)
assert.equal(fit.pool.lanes![1].size, 66 + 2 * LANE_PAD)
assert.equal(fit.pool.h, POOL_TITLE_H + 186 + 102)
assert.equal(fit.pool.w, 700 + 160 + LANE_PAD)
assert.equal(fit.moves.s1, undefined) // already clear of the lane top
assert.equal(fit.moves.s2.y, 160 + 86)
// idempotent: the fitted board needs nothing more
const after = { ...pool, ...fit.pool }
assert.equal(fitPool(after, [{ id: "s1", x: 200, y: 60, w: 160, h: 150 }, { id: 's2', x: 700, y: fit.moves.s2.y, w: 160, h: 66 }]), null)
// text height estimate: longer text, taller box; never below the shape's minimum
assert.equal(estimateShape('rect', 'Go').h, 66)
assert.ok(estimateShape('rect', 'A long step description that wraps onto several lines of text inside the box').h > 90)
// elbow: side midpoints, horizontal/vertical segments only, waypoint moves the middle segment
const r = elbow({ x: 0, y: 0, w: 100, h: 50 }, { x: 300, y: 200, w: 100, h: 50 })
assert.deepEqual(r.points[0], { x: 102, y: 25 })
for (let i = 1; i < r.points.length; i++) assert.ok(r.points[i].x === r.points[i - 1].x || r.points[i].y === r.points[i - 1].y)
assert.equal(elbow({ x: 0, y: 0, w: 100, h: 50 }, { x: 300, y: 200, w: 100, h: 50 }, { x: 250, y: 0 }).points[1].x, 250)
console.log('swimlane + route ok')
