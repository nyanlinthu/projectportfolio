import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { OrgNode, orgTree } from '@/lib/org'
import { tableOps } from '@/lib/table'
import { TableEl } from '@/types'

// The organization chart drawn from a table's rows (lib/org.ts). Used by the Organization chart plan
// (PlansSheet) and by org charts placed straight on a board (TableCard, table.chart === 'org').
// It is also where the chart is built, like the WBS cards: + under a box adds someone who reports to it, tap a
// name to rename, ✕ removes (their reports move up a level). Every change is a row edit in the table below,
// which stays the place for the details (person, team, phase, load…).

const TEAM_COLOR: Record<string, string> = {
  Governance: '#C9A64B', Sporting: '#7FB3D5', Talent: '#92A524', Operations: '#D9925B', Commercial: '#B79AD6',
  Welfare: '#E59A8C', 'Shared service': '#8A93A6', External: '#8A93A6',
}

interface Ops { editing: string | null; setEditing: (id: string | null) => void; add: (parent: string | null) => void; rename: (id: string, v: string) => void; remove: (n: OrgNode, parent: string | null) => void }

export default function OrgChart({ table, editable = true }: { table: TableEl; editable?: boolean }): JSX.Element {
  const t = useMemo(() => orgTree(table), [table])
  const scroller = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState<string | null>(null)
  // a wide tree opens centred on the top of the chart, not on its left-most branch
  useLayoutEffect(() => { const s = scroller.current; if (s) s.scrollLeft = (s.scrollWidth - s.clientWidth) / 2 }, [t.roots.length])

  const col = (name: string): string | undefined => table.columns.find((c) => c.name === name)?.id
  const roleCol = col('Role'), repCol = col('Reports to'), teamCol = col('Team')
  const ops: Ops = {
    editing, setEditing,
    add: (parent) => {
      if (!roleCol) return
      // reuse the template's blank first row rather than leaving it empty above the new one
      const blank = table.rows.find((r) => !Object.values(r.cells).some((v) => v?.trim()))
      const id = blank?.id ?? tableOps.addRow(table.id)
      tableOps.setCell(table.id, id, roleCol, 'New role')
      if (parent && repCol) tableOps.setCell(table.id, id, repCol, `${table.id}:${parent}`)
      const team = parent && teamCol ? table.rows.find((r) => r.id === parent)?.cells[teamCol] : undefined
      if (team && teamCol) tableOps.setCell(table.id, id, teamCol, team)
      setEditing(id)
    },
    rename: (id, v) => { if (roleCol) tableOps.setCell(table.id, id, roleCol, v.trim() || 'Untitled role') },
    remove: (n, parent) => {
      if (repCol) for (const c of n.children) tableOps.setCell(table.id, c.rowId, repCol, parent ? `${table.id}:${parent}` : '')
      tableOps.removeRow(table.id, n.rowId)
    },
  }

  if (!t.roots.length) {
    return (
      <div className="wb-org-empty">
        {editable ? <button className="wb-org-start" onClick={() => ops.add(null)}>+ Add the top role</button> : null}
        <p className="wb-trace-cap">Start with the top role, then use + under any box to add who reports to it. The table below fills itself; add the details there.</p>
      </div>
    )
  }
  return (
    <figure className="wb-org" aria-label="Organization chart">
      <div className="wb-org-scroll" ref={scroller}><ul className="wb-org-tree">{t.roots.map((n) => <Box key={n.rowId} n={n} parent={null} ops={ops} editable={editable} />)}</ul></div>
      <figcaption className="wb-trace-cap">
        {t.roots.length > 1 && <span className="is-warn">{t.roots.length} tops: link each to who they report to, or leave one. </span>}
        {t.cycles > 0 && <span className="is-bad">{t.cycles} reporting loop{t.cycles > 1 ? 's' : ''} broken. </span>}
        {t.dangling > 0 && <span className="is-warn">{t.dangling} “Reports to” not a row of this chart. </span>}
        {editable ? '+ adds a report · tap a name to rename · details go in the table. ' : ''}Dashed = AI agent or freelance.
      </figcaption>
    </figure>
  )
}

function Box({ n, parent, ops, editable }: { n: OrgNode; parent: string | null; ops: Ops; editable: boolean }): JSX.Element {
  const editing = ops.editing === n.rowId
  return (
    <li>
      <span className={`wb-org-box ${n.kind && n.kind !== 'Person' ? 'is-dashed' : ''}`} style={{ '--team': TEAM_COLOR[n.team] ?? '#8A93A6' } as React.CSSProperties}>
        {editing
          ? <input className="wb-org-name" autoFocus defaultValue={n.role} aria-label="Role" onFocus={(e) => e.target.select()}
              onBlur={(e) => { ops.rename(n.rowId, e.target.value); ops.setEditing(null) }}
              onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { e.stopPropagation(); ops.setEditing(null) } }} />
          : <b role={editable ? 'button' : undefined} tabIndex={editable ? 0 : undefined} onClick={() => editable && ops.setEditing(n.rowId)}
              onKeyDown={(e) => { if (editable && e.key === 'Enter') ops.setEditing(n.rowId) }}>{n.role}</b>}
        {(n.person || n.team || n.phase) && <small>{[n.person, n.kind === 'AI agent' ? 'AI agent' : n.team, n.phase].filter(Boolean).join(' · ')}</small>}
        {editable && <button className="wb-org-x" onClick={() => ops.remove(n, parent)} aria-label={`Remove ${n.role}`} title={n.children.length ? 'Remove (their reports move up a level)' : 'Remove'}>✕</button>}
        {editable && <button className="wb-org-add" onClick={() => ops.add(n.rowId)} aria-label={`Add someone who reports to ${n.role}`} title="Add someone who reports to this role">+</button>}
      </span>
      {n.children.length > 0 && <ul>{n.children.map((c) => <Box key={c.rowId} n={c} parent={n.rowId} ops={ops} editable={editable} />)}</ul>}
    </li>
  )
}
