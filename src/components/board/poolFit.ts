import { fitPool, type Box } from '@/lib/swimlane'
import { pauseHistory } from '@/lib/history'
import { poolFollowers, useElementStore } from '@/store/useElementStore'
import type { BoardElement } from '@/types'

/**
 * Grow the swimlane boards on screen so every step fits inside its lane (lib/swimlane.ts `fitPool`, the same rule
 * add_workflow uses), measuring each step as it is actually drawn. Runs after every change to what is shown (text
 * typed, a step moved or resized). Grow only and idempotent, so it settles after one pass. Not an undo step:
 * undoing the text that caused it must not be undone straight back by the next fit.
 */
export function fitPoolsOnScreen(shown: BoardElement[]): void {
  const store = useElementStore.getState()
  for (const pool of shown) {
    if (pool.kind !== 'pool') continue
    if (document.querySelector(`[data-rel-id="${CSS.escape(pool.id)}"]`)?.getAttribute('style')?.includes('translate')) continue // being dragged
    const boxes: Box[] = []
    for (const e of poolFollowers(pool, store.elements)) {
      if (e.kind === 'stroke') continue
      const dom = document.querySelector<HTMLElement>(`[data-rel-id="${CSS.escape(e.id)}"]`)
      if (!dom || !dom.offsetWidth) continue
      boxes.push({ id: e.id, x: e.x, y: e.y, w: dom.offsetWidth, h: dom.offsetHeight })
    }
    const fit = fitPool(pool, boxes)
    if (!fit) continue
    pauseHistory(true)
    try {
      if (Object.keys(fit.pool).length) store.update(pool.id, fit.pool)
      for (const [id, p] of Object.entries(fit.moves)) store.update(id, p)
    } finally { pauseHistory(false) }
  }
}
