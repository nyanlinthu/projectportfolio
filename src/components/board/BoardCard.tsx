import { usePicked } from '@/store/usePicked'
import { memo } from 'react'
import { useCanvasDrag } from 'canvas-kit'
import { KIND_COLOR, KIND_LABEL, NodeView, priorityChip, todayYmd } from '@/lib/board'
import { BoardNode } from '@/types'
import { RiskChip } from './RiskSheet'
import { useSession } from '@/store/useSession'

const initials = (name: string): string => name.trim().split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'

/** A small mark in the card's corner: who added it. "Me" for you, initials for a teammate, ✦ when an AI agent did it. */
function AddedBy({ node }: { node: BoardNode }): JSX.Element | null {
  const myUid = useSession((s) => s.user?.uid)
  // the name comes from the member list by account id (the rules lock the id); the stored name is only a fallback
  const member = useSession((s) => (node.createdByUid ? s.members.find((m) => m.uid === node.createdByUid) : undefined))
  if (!node.createdBy && !node.createdVia) return null
  const mine = !!myUid && node.createdByUid === myUid
  const name = member?.name || member?.email || node.createdBy
  const who = mine ? 'you' : name ?? 'someone'
  const agent = node.createdVia === 'agent'
  const label = agent ? `Added by an AI agent for ${who}` : `Added by ${who}`
  return (
    <span className={`wb-by ${agent ? 'is-agent' : ''} ${mine ? 'is-me' : ''}`} title={label} aria-label={label}>
      {agent ? '✦' : mine ? 'Me' : initials(name ?? '?')}
    </span>
  )
}

interface BoardCardProps {
  node: BoardNode
  view: NodeView
  selected: boolean
  onTap: (id: string) => void
  onMove: (id: string, x: number, y: number) => void
  onAddChild: (id: string) => void
  onCycleStatus: (id: string) => void
  /** false for operators: they cannot add work items */
  canAdd: boolean
  /** may this person change this task's status (managers always; an operator only on their own tasks) */
  canStatus: boolean
  /** how many cards hang directly under this one (0 = nothing to fold) */
  childCount: number
  onToggleFold: (id: string) => void
  /** projects: how many of their plans have been started, of how many (null = none added yet) */
  plans?: { started: number; total: number } | null
  onOpenPlans?: (id: string) => void
  /** set on a sub-milestone (a task with tasks under it): the earliest planned finish of its open work, and how many urgent */
  sub?: { nextDue?: string; urgent: number }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "2026-12-14" -> "14 Dec" */
const shortDate = (ymd: string): string => { const [, m, d] = ymd.split('-').map(Number); return m && d ? `${d} ${MONTHS[m - 1]}` : ymd }

/** A card on the whiteboard. Drag behaviour comes from canvas-kit (one implementation for every canvas item). */
function BoardCard({ node, view, selected, onTap, onMove, onAddChild, onCycleStatus, canAdd, canStatus, childCount, onToggleFold, plans, onOpenPlans, sub }: BoardCardProps): JSX.Element {
  const picked = usePicked((s) => s.ids.includes(node.id))
  const drag = useCanvasDrag({
    x: node.x,
    y: node.y,
    onMove: (x, y) => onMove(node.id, x, y),
    onTap: () => onTap(node.id),
    liftScale: 1.05,
    dragZ: 100000,
  })
  const isTask = node.kind === 'task'
  const accent = isTask ? view.color : KIND_COLOR[node.kind]
  // a leaf task's Eisenhower priority is an edge stripe and a chip (same colours as the board by priority), never a fill
  const prio = (isTask && !sub) || node.kind === 'project' ? priorityChip(node.priority) : null
  const late = !!node.end && node.status !== 'done' && node.end < todayYmd()

  return (
    <div
      ref={drag.ref}
      data-card={node.id}
      className={`canvas-node wb-card wb-${node.kind}${sub ? ' is-sub' : ''}${prio ? ' has-prio' : ''} ${selected ? 'is-selected' : ''} ${picked ? 'is-picked' : ''}`}
      style={{ ...drag.style, '--accent': accent, ...(prio ? { '--prio': prio.color } : {}) } as React.CSSProperties}
      {...drag.handlers}
    >
      <div className="wb-kicker">
        <span className="wb-kind">{sub ? 'Sub-milestone' : KIND_LABEL[node.kind]}</span>
        {onOpenPlans && plans !== undefined && (
          <button className={`wb-plans-chip ${plans && plans.started === plans.total ? 'is-full' : ''}`} onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => { e.stopPropagation(); onOpenPlans(node.id) }}
            aria-label={plans ? `Project plans: ${plans.started} of ${plans.total} started` : 'Add project plans'}>
            ▤ {plans ? `${plans.started}/${plans.total}` : '+'}
          </button>
        )}
        {(!isTask || sub) && view.total > 0 && <span>{view.done}/{view.total}</span>}
        {isTask && !sub && <RiskChip taskId={node.id} />}
        {isTask && !sub && node.end && <span className={`wb-due ${late ? 'is-late' : ''}`} title={late ? 'Past its planned finish' : 'Planned finish'}>due {shortDate(node.end)}</span>}
      </div>
      <div className="wb-title">{node.title}</div>

      {isTask && view.leaf ? (
        <div className="wb-pillrow">
        <button
          className="wb-pill"
          disabled={!canStatus}
          style={{ color: view.color, borderColor: view.color }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onCycleStatus(node.id) }}
          aria-label={`Status: ${view.label}. Tap to advance.`}
        >
          <i style={{ background: view.color }} />{view.label}
        </button>
        <span className="wb-facts">
          {prio && <span className="wb-prio" style={{ color: prio.color, borderColor: prio.color }}>{prio.name}</span>}
          {node.assignee && <span className="wb-ini" title={node.assignee}>{initials(node.assignee)}</span>}
        </span>
        <AddedBy node={node} />
        </div>
      ) : (
        <div className="wb-meter">
          <div className="wb-bar"><div style={{ width: `${view.pct}%`, background: view.color }} /></div>
          <span style={{ color: view.color }}>{view.total || isTask ? `${view.pct}%` : '–'}</span>
          <AddedBy node={node} />
        </div>
      )}
      {sub && (sub.nextDue || sub.urgent > 0) && (
        <div className="wb-facts is-sub">
          {sub.nextDue && <span className={`wb-due ${sub.nextDue < todayYmd() ? 'is-late' : ''}`} title="Earliest planned finish of the open tasks under it">next due {shortDate(sub.nextDue)}</span>}
          {sub.urgent > 0 && <span className="wb-prio" style={{ color: priorityChip('urgent')!.color, borderColor: priorityChip('urgent')!.color }}>{sub.urgent} urgent</span>}
        </div>
      )}

      {childCount > 0 && (
        <button className="wb-fold" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); onToggleFold(node.id) }}
          aria-expanded={!node.collapsed} aria-label={node.collapsed ? `Unfold ${childCount} below` : 'Fold away what is below'}>
          {node.collapsed ? `▸ ${childCount}` : '▾'}
        </button>
      )}
      {canAdd && <button
        className="wb-add"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); onAddChild(node.id) }}
        aria-label="Add below"
      >+</button>}
    </div>
  )
}

export default memo(BoardCard)
