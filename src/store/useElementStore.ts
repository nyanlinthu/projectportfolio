import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { ChecklistGroup } from 'canvas-kit'
import { STORE_KEYS } from '@/lib/demo'
import { withLiveScopes } from '@/lib/scope'
import { BoardElement, KanbanCard, PageLink, PoolEl, PoolLane, TableColumn, TableRow } from '@/types'

/** Whether `e` sits on swimlane board `pool` (its top-left corner is inside the board): it moves with the board and goes when the board goes. */
export const isOnPool = (pool: PoolEl, e: BoardElement): boolean =>
  e.id !== pool.id && e.scopeId === pool.scopeId && e.kind !== 'connector' && e.x >= pool.x && e.y >= pool.y && e.x <= pool.x + pool.w && e.y <= pool.y + pool.h

/** Everything sitting on swimlane board `pool`: what moves, and goes, with it. */
export const poolFollowers = (pool: BoardElement, elements: BoardElement[]): BoardElement[] =>
  pool.kind === 'pool' ? elements.filter((e) => isOnPool(pool, e)) : []

const newId = (): string => 'e' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)

// Distributive, so each element kind keeps its own fields when `id` is left out.
type NewElement = BoardElement extends infer E ? (E extends BoardElement ? Omit<E, 'id'> : never) : never
type ElementPatch = { text?: string; color?: string; x?: number; y?: number; z?: number; groups?: ChecklistGroup[]; cards?: KanbanCard[]; title?: string; label?: string; columns?: TableColumn[]; rows?: TableRow[]; body?: string; links?: PageLink[]; fill?: string; line?: string; w?: number; h?: number; dw?: number; dh?: number; rot?: number; dir?: 'rows' | 'cols'; lanes?: PoolLane[]; route?: 'orthogonal' | 'straight'; waypoints?: { x: number; y: number }[] }

interface ElementStore {
  elements: BoardElement[]
  /** true once the browser refused to store more (pasted images fill it quickly) */
  storageFull: boolean
  add: (el: NewElement) => string
  update: (id: string, patch: ElementPatch) => void
  remove: (id: string) => void
  /** Put an element (a swimlane board with everything on it and the arrows between them) on another board at x, y. */
  moveToBoard: (id: string, scopeId: string, x: number, y: number) => void
  /** Shift the bend points of arrows whose two ends both moved by dx, dy (moving a group keeps its arrows' shape). */
  shiftArrows: (moved: Set<string>, dx: number, dy: number) => void
  setZ: (z: Record<string, number>) => void
  /** Drop elements whose card no longer exists, and arrows that have lost an end. */
  prune: (liveNodes: Set<string>) => void
}

// Browser storage is small (about 5 MB). A failed write must not break the board, so it is caught and surfaced.
const safeStorage = createJSONStorage(() => ({
  getItem: (k: string) => localStorage.getItem(k),
  removeItem: (k: string) => localStorage.removeItem(k),
  setItem: (k: string, v: string) => {
    try { localStorage.setItem(k, v); if (useElementStore.getState().storageFull) useElementStore.setState({ storageFull: false }) }
    catch { useElementStore.setState({ storageFull: true }) }
  },
}))

export const useElementStore = create<ElementStore>()(
  persist(
    (set) => ({
      elements: [],
      storageFull: false,
      add: (el) => { const id = newId(); set((s) => ({ elements: [...s.elements, { ...el, id } as BoardElement] })); return id },
      update: (id, patch) => set((s) => ({ elements: s.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as BoardElement) : e)) })),
      // deleting a swimlane board deletes what is on it too (arrows left without an end are pruned afterwards)
      remove: (id) => set((s) => {
        const target = s.elements.find((e) => e.id === id)
        const gone = new Set<string>([id])
        if (target) for (const e of poolFollowers(target, s.elements)) gone.add(e.id)
        return { elements: s.elements.filter((e) => !gone.has(e.id)) }
      }),
      moveToBoard: (id, scopeId, x, y) => set((s) => {
        const target = s.elements.find((e) => e.id === id)
        if (!target || target.kind === 'connector') return s
        const dx = x - target.x, dy = y - target.y
        const moved = new Set([id, ...poolFollowers(target, s.elements).map((e) => e.id)])
        return { elements: s.elements.map((e) => {
          if (moved.has(e.id)) return { ...e, scopeId, x: e.x + dx, y: e.y + dy } as BoardElement
          if (e.kind === 'connector' && moved.has(e.fromId) && moved.has(e.toId))
            return { ...e, scopeId, ...(e.waypoints ? { waypoints: e.waypoints.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : {}) }
          return e
        }) }
      }),
      shiftArrows: (moved, dx, dy) => set((s) => (!dx && !dy ? s : { elements: s.elements.map((e) =>
        e.kind === 'connector' && e.waypoints?.length && moved.has(e.fromId) && moved.has(e.toId) ? { ...e, waypoints: e.waypoints.map((p) => ({ x: p.x + dx, y: p.y + dy })) } : e) })),
      setZ: (z) => set((s) => ({ elements: s.elements.map((e) => (z[e.id] !== undefined && z[e.id] !== e.z ? { ...e, z: z[e.id] } : e)) })),
      prune: (live) => set((s) => {
        const scoped = withLiveScopes(live, s.elements)
        const ids = new Set([...live, ...scoped.map((e) => e.id)])
        const kept = scoped.filter((e) => e.kind !== 'connector' || (ids.has(e.fromId) && ids.has(e.toId)))
        return kept.length === s.elements.length ? s : { elements: kept }
      }),
    }),
    { name: STORE_KEYS.elements, storage: safeStorage, partialize: (s) => ({ elements: s.elements }) as ElementStore }
  )
)
