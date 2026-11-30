import { useLayoutEffect, useMemo, useRef } from 'react'
import { OrgNode, orgTree } from '@/lib/org'
import { TableEl } from '@/types'

// The organization chart drawn from a table's rows (lib/org.ts). Used by the Organization chart plan
// (PlansSheet) and by org charts placed straight on a board (TableCard, table.chart === 'org').

const TEAM_COLOR: Record<string, string> = {
  Governance: '#C9A64B', Sporting: '#7FB3D5', Talent: '#92A524', Operations: '#D9925B', Commercial: '#B79AD6',
  Welfare: '#E59A8C', 'Shared service': '#8A93A6', External: '#8A93A6',
}

/**
 * The organization chart, drawn from the table under it (lib/org.ts): a top-down tree on wide screens, an indented
 * outline on a phone (CSS only). AI agents and freelancers are dashed so the people stand out.
 */
export default function OrgChart({ table }: { table: TableEl }): JSX.Element {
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

