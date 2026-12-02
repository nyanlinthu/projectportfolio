import type { BoardElement, BoardNode, TableEl } from '@/types'
import { splitLinks } from '@/lib/links'

/**
 * Risks where the work happens (pure; the tree, boards, timeline, risk table, project_health and the header all
 * read this). A table is a risk register when its title says "Risk" and it has a link column named
 * "Mitigation task" and/or "Affects". Every task linked from an OPEN row (Status is not Closed) carries that risk.
 *
 * Signal: a High-impact open risk whose mitigation task is overdue, or has not started 7 days after its planned
 * start. Those are what project_health and the header count.
 */
export interface Risk {
  tableId: string; rowId: string; risk: string; probability: string; impact: string; trigger: string; response: string
  status: string; mitigation: string[]; affects: string[]
}
const col = (t: TableEl, name: string): string | undefined => t.columns.find((c) => c.name.trim().toLowerCase() === name.toLowerCase())?.id
const MITIGATION = 'mitigation task', AFFECTS = 'affects'

export const isRiskRegister = (e: BoardElement): e is TableEl =>
  e.kind === 'table' && /risk/i.test(e.title ?? '') && e.columns.some((c) => c.type === 'link' && [MITIGATION, AFFECTS].includes(c.name.trim().toLowerCase()))

export function openRisks(elements: BoardElement[]): Risk[] {
  const out: Risk[] = []
  for (const t of elements) {
    if (!isRiskRegister(t)) continue
    const c = { risk: t.columns[0]?.id, p: col(t, 'probability'), i: col(t, 'impact'), trig: col(t, 'trigger to watch'), resp: col(t, 'if it happens') ?? col(t, 'contingency') ?? col(t, 'response'),
      st: col(t, 'status'), mit: t.columns.find((x) => x.type === 'link' && x.name.trim().toLowerCase() === MITIGATION)?.id,
      aff: t.columns.find((x) => x.type === 'link' && x.name.trim().toLowerCase() === AFFECTS)?.id }
    for (const r of t.rows) {
      const v = (id?: string): string => (id ? (r.cells[id] ?? '').trim() : '')
      if (/^closed$/i.test(v(c.st))) continue
      const mitigation = splitLinks(v(c.mit)), affects = splitLinks(v(c.aff))
      if (!v(c.risk) && !mitigation.length && !affects.length) continue
      out.push({ tableId: t.id, rowId: r.id, risk: v(c.risk) || 'Untitled risk', probability: v(c.p), impact: v(c.i), trigger: v(c.trig), response: v(c.resp), status: v(c.st), mitigation, affects })
    }
  }
  return out
}

/** Open risks per task id (a task linked as mitigation or as affected). */
export function risksByTask(elements: BoardElement[], nodes: Record<string, BoardNode>): Map<string, Risk[]> {
  const m = new Map<string, Risk[]>()
  for (const r of openRisks(elements)) for (const k of new Set([...r.mitigation, ...r.affects])) if (nodes[k]?.kind === 'task') m.set(k, [...(m.get(k) ?? []), r])
  return m
}

const DAY = 86_400_000
const dayOf = (ymd: string): number => Math.round(Date.parse(`${ymd}T00:00:00Z`) / DAY)

/** A task past its planned finish and not done (the red in the mitigation cell and the sheet). */
export const isOverdue = (t: Pick<BoardNode, 'end' | 'status'>, today: string): boolean => !!t.end && t.status !== 'done' && t.end < today

export interface RiskSignal { risk: Risk; task: BoardNode; why: 'overdue' | 'not started' }
/** High-impact open risks whose mitigation task is overdue, or still not started 7+ days after its planned start. */
export function riskSignals(elements: BoardElement[], nodes: Record<string, BoardNode>, today: string, under?: (id: string) => boolean): RiskSignal[] {
  const out: RiskSignal[] = []
  for (const r of openRisks(elements)) {
    if (!/^high$/i.test(r.impact)) continue
    for (const id of r.mitigation) {
      const t = nodes[id]
      if (!t || t.kind !== 'task' || t.status === 'done' || (under && !under(id))) continue
      if (isOverdue(t, today)) out.push({ risk: r, task: t, why: 'overdue' })
      else if ((t.status ?? 'backlog') === 'backlog' && t.start && dayOf(today) - dayOf(t.start) >= 7) out.push({ risk: r, task: t, why: 'not started' })
    }
  }
  return out
}
