import { create } from 'zustand'
import { isOverdue, risksByTask, type Risk } from '@/lib/risks'
import { STATUSES, todayYmd } from '@/lib/board'
import { useBoardStore } from '@/store/useBoardStore'
import { useElementStore } from '@/store/useElementStore'
import type { BoardElement, BoardNode } from '@/types'

// Risks on the work itself: a "⚠ risk" chip on any task an open risk-register row links to (tree cards, board
// chips), and a sheet listing those risks over the current view (never navigates away). Logic: lib/risks.ts.

let memo: { els: BoardElement[]; nodes: Record<string, BoardNode>; map: Map<string, Risk[]> } | null = null
/** Open risks per task, computed once per change of the board (every chip shares it). */
export function useRiskMap(): Map<string, Risk[]> {
  const els = useElementStore((s) => s.elements), nodes = useBoardStore((s) => s.nodes)
  if (memo?.els !== els || memo.nodes !== nodes) memo = { els, nodes, map: risksByTask(els, nodes) }
  return memo.map
}

const useRiskSheet = create<{ taskId: string | null; open: (id: string | null) => void }>((set) => ({ taskId: null, open: (taskId) => set({ taskId }) }))

/** The chip: count of open risks on a task; tap opens the sheet. Nothing when there are none. */
export function RiskChip({ taskId }: { taskId: string }): JSX.Element | null {
  const n = useRiskMap().get(taskId)?.length ?? 0
  if (!n) return null
  return (
    <button className="wb-riskchip" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); useRiskSheet.getState().open(taskId) }}
      aria-label={`${n} open risk${n === 1 ? '' : 's'} on this task`} title="Open risks on this task">⚠ {n} risk{n > 1 ? 's' : ''}</button>
  )
}

/** One line for a timeline bar's tooltip. */
export const riskNote = (risks: Risk[] | undefined): string => (risks?.length ? `\n⚠ ${risks.length} open risk${risks.length === 1 ? '' : 's'}: ${risks.map((r) => r.risk).join('; ')}` : '')

/** A linked task's status dot and due date, red when overdue: the risk table's mitigation cell and the sheet. */
export function TaskDue({ id, withTitle }: { id: string; withTitle?: boolean }): JSX.Element | null {
  const t = useBoardStore((s) => s.nodes[id])
  if (!t || t.kind !== 'task') return null
  const color = STATUSES.find((x) => x.id === (t.status ?? 'backlog'))?.color
  const late = isOverdue(t, todayYmd())
  return <span className={`wb-linkdue ${late ? 'is-late' : ''}`} title={`${t.status ?? 'backlog'}${t.end ? ` · due ${t.end}` : ''}${late ? ' · overdue' : ''}`}><i style={{ background: color }} />{withTitle && <b>{t.title}</b>}{t.end ? t.end.slice(5).replace('-', '/') : '—'}{late ? ' late' : ''}</span>
}

export default function RiskSheet(): JSX.Element | null {
  const taskId = useRiskSheet((s) => s.taskId)
  const map = useRiskMap()
  const task = useBoardStore((s) => (taskId ? s.nodes[taskId] : undefined))
  if (!taskId || !task) return null
  const risks = map.get(taskId) ?? []
  const close = (): void => useRiskSheet.getState().open(null)
  return (
    <div className="wb-risksheet-scrim" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) close() }}>
      <section className="wb-risksheet" role="dialog" aria-label={`Risks on ${task.title}`}>
        <header><span>⚠ Open risks</span><b>{task.title}</b><button onClick={close} aria-label="Close">✕</button></header>
        {!risks.length && <p className="wb-view-empty">No open risks link to this task any more.</p>}
        {risks.map((r) => (
          <article key={r.tableId + r.rowId} className="wb-risk">
            <h3>{r.risk}</h3>
            <dl>
              <dt>Probability × impact</dt><dd><i className={`is-${r.probability.toLowerCase()}`}>{r.probability || '—'}</i> × <i className={`is-${r.impact.toLowerCase()}`}>{r.impact || '—'}</i></dd>
              {r.trigger && <><dt>Trigger to watch</dt><dd>{r.trigger}</dd></>}
              {r.response && <><dt>Contingency</dt><dd>{r.response}</dd></>}
              <dt>Mitigation task</dt><dd>{r.mitigation.length ? r.mitigation.map((k) => <TaskDue key={k} id={k} withTitle />) : '—'}</dd>
              <dt>Status</dt><dd>{r.status || 'Open'}{r.mitigation.includes(taskId) ? ' · this task is the mitigation' : ''}</dd>
            </dl>
          </article>
        ))}
      </section>
    </div>
  )
}
