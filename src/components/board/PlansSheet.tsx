import { useEscape } from '@/hooks/useEscape'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChecklistEditor } from 'canvas-kit'
import { addPlan, addStarterKit, isStarted, Plan, plansOf, STARTER, templateOf, TEMPLATES } from '@/lib/pmkit'
import { useElementStore } from '@/store/useElementStore'
import { useBoardStore } from '@/store/useBoardStore'
import { deriveBoard } from '@/lib/board'
import { traceRequirements, TraceFlag } from '@/lib/trace'
import { OrgNode, orgTree, raciCheck } from '@/lib/org'
import { BoardNode } from '@/types'
import { AutosizeTextarea } from 'canvas-kit'
import TableCard from './TableCard'

interface PlansSheetProps {
  project: BoardNode
  canEdit: boolean
  /** start on this plan (e.g. arriving from search) */
  openId?: string
  onOpenRow: (tableId: string, rowId: string) => void
  onClose: () => void
}

/**
 * A project's plans (lib/pmkit.ts), over the board: the list with what has been started, one plan open at a time,
 * and the other knowledge areas to add. The board stays where it was underneath.
 */
export default function PlansSheet({ project, canEdit, openId, onOpenRow, onClose }: PlansSheetProps): JSX.Element {
  const elements = useElementStore((s) => s.elements)
  const update = useElementStore((s) => s.update)
  const remove = useElementStore((s) => s.remove)
  /** the plan whose ✕ was tapped once: a second tap removes it (no browser dialog) */
  const [removing, setRemoving] = useState<string | null>(null)
  const plans = useMemo(() => plansOf(project.id, elements), [project.id, elements])
  const [open, setOpen] = useState<string | null>(openId ?? null)
  const [adding, setAdding] = useState(false)
  const doc = plans.find((p) => p.id === open)
  const missing = TEMPLATES.filter((t) => !plans.some((p) => p.kit === t.id))
  const started = plans.filter(isStarted).length
  useEscape(() => { if (doc) setOpen(null); else onClose() })

  return (
    <div className="wb-plans-backdrop" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <section className="wb-plans" role="dialog" aria-label={`Plans for ${project.title}`}>
        <header className="wb-plans-head">
          {doc ? <button className="wb-x" onClick={() => setOpen(null)} aria-label="Back to all plans">‹</button> : null}
          <div className="wb-plans-titles">
            <span className="wb-kicker"><span>{doc ? `${templateOf(doc.kit)?.area ?? ''} · ${project.title}` : `Project plans · ${started}/${plans.length} started`}</span></span>
            <h2>{doc ? ('title' in doc && doc.title) || templateOf(doc.kit)?.title : project.title}</h2>
          </div>
          <button className="wb-x" onClick={onClose} aria-label="Close plans">✕</button>
        </header>

        {doc ? <PlanDoc doc={doc} projectId={project.id} canEdit={canEdit} onOpenRow={onOpenRow} onTitle={(title) => update(doc.id, { title })} onBody={(body) => update(doc.id, { body })}
          onGroups={(groups) => update(doc.id, { groups })} /> : (
          <div className="wb-plans-body">
            {plans.length === 0 && (
              <div className="wb-plans-empty">
                <p>No plans yet. The starter kit is what PMI expects every project to keep:</p>
                <p className="wb-plans-names">{STARTER.map((t) => t.title).join(' · ')}</p>
                {canEdit && <button className="wb-plans-cta" onClick={() => addStarterKit(project.id)}>Add the starter kit</button>}
              </div>
            )}
            <ul className="wb-plans-list">
              {plans.map((p) => {
                const t = templateOf(p.kit)
                return (
                  <li key={p.id} className="wb-plans-row">
                    <button onClick={() => { setRemoving(null); setOpen(p.id) }}>
                      <i className={`wb-plans-dot ${isStarted(p) ? 'is-on' : ''}`} aria-label={isStarted(p) ? 'Started' : 'Not started'} />
                      <span className="wb-plans-name">{('title' in p && p.title) || t?.title}<small>{t?.hint}</small></span>
                      <span className="wb-plans-area">{t?.area}<small>{t?.domain}</small></span>
                    </button>
                    {canEdit && (removing === p.id
                      ? <button className="wb-plans-rm is-sure" onClick={() => { remove(p.id); setRemoving(null) }}
                          title={isStarted(p) ? 'Removes this plan and everything written in it' : 'Removes this plan'}>Remove</button>
                      : <button className="wb-plans-rm" onClick={() => setRemoving(p.id)} aria-label={`Remove ${('title' in p && p.title) || t?.title}`} title="Remove this plan">✕</button>)}
                  </li>
                )
              })}
            </ul>
            {canEdit && plans.length > 0 && missing.length > 0 && (
              adding ? (
                <div className="wb-plans-add">
                  <div className="wb-kicker"><span>Add a plan, by knowledge area</span></div>
                  {missing.map((t) => (
                    <button key={t.id} onClick={() => { const id = addPlan(project.id, t.id); setAdding(false); if (id) setOpen(id) }}>
                      <span className="wb-plans-name">{t.title}<small>{t.hint}</small></span>
                      <span className="wb-plans-area">{t.area}<small>{t.domain}</small></span>
                    </button>
                  ))}
                </div>
              ) : <button className="wb-plans-more" onClick={() => setAdding(true)}>+ Add a plan ({missing.length} more)</button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}

function PlanDoc({ doc, projectId, canEdit, onOpenRow, onTitle, onBody, onGroups }: { doc: Plan; projectId: string; canEdit: boolean; onOpenRow: PlansSheetProps['onOpenRow']; onTitle: (t: string) => void; onBody: (b: string) => void; onGroups: (g: Extract<Plan, { kind: 'checklist' }>['groups']) => void }): JSX.Element {
  const t = templateOf(doc.kit)
  if (doc.kind === 'checklist') {
    const items = doc.groups.flatMap((g) => g.items)
    return (
      <div className="wb-plans-body wb-plans-check">
        {t?.hint && <p className="wb-plans-hint">{t.hint} <b>{items.filter((i) => i.done).length}/{items.length} done</b></p>}
        <ChecklistEditor groups={doc.groups} onChange={(groups) => { if (canEdit) onGroups(groups) }} />
      </div>
    )
  }
  if (doc.kind === 'table') {
    return (
      <div className="wb-plans-body wb-plans-doc">
        {t?.hint && <p className="wb-plans-hint">{t.hint}</p>}
        {doc.kit === 'risks' && <RiskMatrix table={doc} />}
        {doc.kit === 'requirements' && <TraceCoverage table={doc} projectId={projectId} />}
        {doc.kit === 'orgchart' && <OrgChart table={doc} />}
        {doc.kit === 'raci' && <RaciCheckPanel table={doc} projectId={projectId} />}
        <TableCard el={doc} selected onSelect={() => undefined} onOpenRow={onOpenRow} />
      </div>
    )
  }
  return (
    <div className="wb-plans-body wb-plans-page">
      {t?.hint && <p className="wb-plans-hint">{t.hint}</p>}
      <input className="wb-peek-title" value={doc.title} disabled={!canEdit} maxLength={120} aria-label="Title" onChange={(e) => onTitle(e.target.value)} />
      <AutosizeTextarea value={doc.body} disabled={!canEdit} aria-label={doc.title} onChange={(e) => onBody(e.target.value)} />
    </div>
  )
}

/**
 * PMBOK's probability × impact matrix, read from the register itself: how many open risks sit in each cell.
 * Top right is where attention goes first.
 */
function RiskMatrix({ table }: { table: Extract<Plan, { kind: 'table' }> }): JSX.Element {
  const col = (name: string): string | undefined => table.columns.find((c) => c.name === name)?.id
  const p = col('Probability'), i = col('Impact'), st = col('Status')
  const LEVELS = ['Low', 'Medium', 'High']
  const count = (pl: string, il: string): number => table.rows.filter((r) => p && i && r.cells[p] === pl && r.cells[i] === il && (!st || r.cells[st] !== 'Closed')).length
  const heat = (pi: number, ii: number): string => ['#3d6b4a', '#7a7a3a', '#9a5a2e', '#a33a32'][Math.min(3, Math.floor((pi + ii) * 0.75))]
  const unrated = table.rows.filter((r) => p && i && (!r.cells[p] || !r.cells[i]) && Object.values(r.cells).some((v) => v)).length
  return (
    <figure className="wb-riskmx" aria-label="Probability and impact matrix">
      <div className="wb-riskmx-grid">
        <span className="wb-riskmx-y">Probability</span>
        {[...LEVELS].reverse().map((pl, row) => (
          <div key={pl} className="wb-riskmx-row">
            <span className="wb-riskmx-lab">{pl}</span>
            {LEVELS.map((il, ii) => { const n = count(pl, il); return <span key={il} className={`wb-riskmx-cell ${n ? 'is-on' : ''}`} style={{ background: heat(2 - row, ii) }}>{n || ''}</span> })}
          </div>
        ))}
        <div className="wb-riskmx-row"><span className="wb-riskmx-lab" />{LEVELS.map((l) => <span key={l} className="wb-riskmx-lab is-x">{l}</span>)}</div>
        <span className="wb-riskmx-x">Impact</span>
      </div>
      <figcaption>Open risks by probability and impact. Work the top-right first.{unrated ? ` ${unrated} not rated yet.` : ''}</figcaption>
    </figure>
  )
}

const FLAG: Record<TraceFlag, { label: string; color: string }> = {
  'no-work': { label: 'No work linked', color: '#C0392B' },
  'not-started': { label: 'Not started', color: '#8A93A6' },
  'in-progress': { label: 'In progress', color: '#C9A64B' },
  'ready-to-verify': { label: 'Built, verify it', color: '#7FB3D5' },
  verified: { label: 'Verified', color: '#92A524' },
  'verified-early': { label: 'Ticked before work is done', color: '#D9822B' },
}

/**
 * The traceability check, read live from the register and the card tree (lib/trace.ts): how far each requirement's
 * linked work has got, Musts nothing delivers, and tasks no requirement asks for.
 */
function TraceCoverage({ table, projectId }: { table: Extract<Plan, { kind: 'table' }>; projectId: string }): JSX.Element | null {
  const nodes = useBoardStore((s) => s.nodes)
  const t = useMemo(() => { const { view } = deriveBoard(nodes); return traceRequirements(table, projectId, nodes, (n) => view(n).pct) }, [table, projectId, nodes])
  if (!t.rows.length) return <p className="wb-trace-cap">Write a requirement, then link the card that delivers it in <b>Delivered by</b>. Coverage shows here.</p>
  const verified = t.rows.filter((r) => r.flag === 'verified').length
  return (
    <figure className="wb-trace" aria-label="Requirements coverage">
      <figcaption className="wb-trace-cap">
        <b>{verified}/{t.rows.length} verified</b>
        {t.mustGaps > 0 && <span className="is-bad"> · {t.mustGaps} Must{t.mustGaps > 1 ? 's' : ''} with no work</span>}
        {t.untraced.length > 0 && <span className="is-warn" title={t.untraced.map((n) => n.title).join(', ')}> · {t.untraced.length} task{t.untraced.length > 1 ? 's' : ''} no requirement asks for</span>}
      </figcaption>
      <ul className="wb-trace-list">
        {t.rows.map((r) => (
          <li key={r.rowId}>
            <span className="wb-trace-name">{r.priority && <small>{r.priority}</small>}{r.title}</span>
            <span className="wb-trace-bar" aria-label={`${r.pct}% of linked work done`}><i style={{ width: `${r.pct}%`, background: FLAG[r.flag].color }} /></span>
            <span className="wb-trace-flag" style={{ color: FLAG[r.flag].color }}>{FLAG[r.flag].label}</span>
          </li>
        ))}
      </ul>
      {t.untraced.length > 0 && <p className="wb-trace-cap is-warn">Untraced: {t.untraced.slice(0, 6).map((n) => n.title).join(' · ')}{t.untraced.length > 6 ? ` +${t.untraced.length - 6}` : ''}</p>}
    </figure>
  )
}

const TEAM_COLOR: Record<string, string> = {
  Governance: '#C9A64B', Sporting: '#7FB3D5', Talent: '#92A524', Operations: '#D9925B', Commercial: '#B79AD6',
  Welfare: '#E59A8C', 'Shared service': '#8A93A6', External: '#8A93A6',
}

/**
 * The organization chart, drawn from the table under it (lib/org.ts): a top-down tree on wide screens, an indented
 * outline on a phone (CSS only). AI agents and freelancers are dashed so the people stand out.
 */
function OrgChart({ table }: { table: Extract<Plan, { kind: 'table' }> }): JSX.Element {
  const t = useMemo(() => orgTree(table), [table])
  const scroller = useRef<HTMLDivElement>(null)
  // a wide tree opens centred on the top of the chart, not on its left-most branch
  useLayoutEffect(() => { const s = scroller.current; if (s) s.scrollLeft = (s.scrollWidth - s.clientWidth) / 2 }, [t.roots.length])
  if (!t.roots.length) return <p className="wb-trace-cap">Add a role per row, then link who it reports to in <b>Reports to</b> (another row). The chart draws itself here.</p>
  const Box = ({ n }: { n: OrgNode }): JSX.Element => (
    <li>
      <span className={`wb-org-box ${n.kind && n.kind !== 'Person' ? 'is-dashed' : ''}`} style={{ '--team': TEAM_COLOR[n.team] ?? '#8A93A6' } as React.CSSProperties}>
        <b>{n.role}</b>
        {(n.person || n.team || n.phase) && <small>{[n.person, n.kind === 'AI agent' ? 'AI agent' : n.team, n.phase].filter(Boolean).join(' · ')}</small>}
      </span>
      {n.children.length > 0 && <ul>{n.children.map((c) => <Box key={c.rowId} n={c} />)}</ul>}
    </li>
  )
  return (
    <figure className="wb-org" aria-label="Organization chart">
      <div className="wb-org-scroll" ref={scroller}><ul className="wb-org-tree">{t.roots.map((n) => <Box key={n.rowId} n={n} />)}</ul></div>
      <figcaption className="wb-trace-cap">
        {t.roots.length > 1 && <span className="is-warn">{t.roots.length} tops: link each to who they report to, or leave one. </span>}
        {t.cycles > 0 && <span className="is-bad">{t.cycles} reporting loop{t.cycles > 1 ? 's' : ''} broken. </span>}
        {t.dangling > 0 && <span className="is-warn">{t.dangling} “Reports to” not a row of this chart. </span>}
        Dashed = AI agent or freelance.
      </figcaption>
    </figure>
  )
}

/** The RACI rule check (lib/org.ts): one Accountable, at least one Responsible, nobody answering for everything. */
function RaciCheckPanel({ table, projectId }: { table: Extract<Plan, { kind: 'table' }>; projectId: string }): JSX.Element {
  const nodes = useBoardStore((s) => s.nodes)
  const c = useMemo(() => raciCheck(table, projectId, nodes), [table, projectId, nodes])
  if (!c.rows.length) return <p className="wb-trace-cap">One row per deliverable or decision. Exactly one person is <b>Accountable</b>; at least one is <b>Responsible</b>.</p>
  const ok = !c.bad && !c.overloaded.length && !c.uncovered.length
  return (
    <figure className="wb-trace" aria-label="RACI check">
      <figcaption className="wb-trace-cap">
        {ok ? <b>All {c.rows.length} rows have one Accountable and a Responsible.</b> : <b>{c.rows.length - c.bad}/{c.rows.length} rows pass</b>}
        {c.overloaded.map((o) => <span key={o.name} className="is-warn"> · {o.name} is Accountable for {o.count}</span>)}
        {c.uncovered.length > 0 && <span className="is-warn" title={c.uncovered.map((n) => n.title).join(', ')}> · {c.uncovered.length} milestone{c.uncovered.length > 1 ? 's' : ''} with no RACI row</span>}
      </figcaption>
      {c.bad > 0 && <ul className="wb-trace-list">
        {c.rows.filter((r) => r.issues.length).map((r) => (
          <li key={r.rowId} className="is-two"><span className="wb-trace-name">{r.title}</span><span className="wb-trace-flag" style={{ color: '#E06B5E' }}>{r.issues.join(' · ')}</span></li>
        ))}
      </ul>}
    </figure>
  )
}
