import assert from 'node:assert/strict'
import { withLiveScopes } from '../src/lib/scope'
import type { BoardElement } from '../src/types'

const el = (id: string, scopeId: string, extra: Record<string, unknown> = {}): BoardElement => ({ id, scopeId, x: 0, y: 0, kind: 'sticky', text: id, color: '', ...extra } as BoardElement)
const els = [
  el('plan', 'P', { kind: 'table', kit: 'risks', columns: [], rows: [{ id: 'r', cells: {} }] }),
  el('onPlan', 'plan'),                 // on a plan's own board
  el('onRow', 'plan:r'),                // on a row page
  el('onUnknown', 'future'),            // host element of a kind this code may not know
  el('future', 'P', { kind: 'someday' }),
  el('orphan', 'gone'),                 // its host was deleted
  el('onOrphan', 'orphan'),             // nested under the deleted one
  el('onDeadCard', 'X'),
]
assert.deepEqual(withLiveScopes(new Set(['P']), els).map((e) => e.id), ['plan', 'onPlan', 'onRow', 'onUnknown', 'future'])
console.log('scope ok')
