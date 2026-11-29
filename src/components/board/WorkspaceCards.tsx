import { useEffect, useState } from 'react'
import { useCanvasDrag } from 'canvas-kit'
import { openWorkspace, workspaceGlance, WorkspaceGlance } from '@/services/cloud'
import { useSession, WorkspaceRef } from '@/store/useSession'

const GAP = 300 // default distance from one top card to the next, in board units

// Where you dragged each workspace card, per board you saw it from. Kept in this browser only: it is your
// arrangement, not something to sync to the team.
const spotKey = (here: string, other: string): string => `pp-wscard:${here}:${other}`
const readSpot = (k: string): { x: number; y: number } | null => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : null } catch { return null } }
const saveSpot = (k: string, p: { x: number; y: number }): void => { try { localStorage.setItem(k, JSON.stringify(p)) } catch { /* private mode: it just won't be remembered */ } }

const ago = (t: number): string => {
  if (!t) return ''
  const m = Math.round((Date.now() - t) / 60_000)
  return m < 1 ? 'just now' : m < 60 ? `${m}m ago` : m < 1440 ? `${Math.round(m / 60)}h ago` : `${Math.round(m / 1440)}d ago`
}

/**
 * The other workspaces you belong to, as cards beside this workspace's top card on the same canvas: tap one to go
 * into it, drag it anywhere. Each shows a glance (what you have there, task progress, last change) read with the same
 * access limits as the live sync. Each workspace's data stays its own. Nothing shows with one workspace.
 */
export default function WorkspaceCards({ at }: { at: { x: number; y: number } }): JSX.Element | null {
  const { workspaces, workspaceId, user } = useSession()
  const others = workspaces.filter((w) => w.id !== workspaceId)
  if (!others.length || !workspaceId) return null
  return <>{others.map((w, i) => <WorkspaceCard key={w.id} ws={w} here={workspaceId} mine={w.id === user?.uid} fallback={{ x: at.x + GAP * (i + 1), y: at.y }} />)}</>
}

function WorkspaceCard({ ws, here, mine, fallback }: { ws: WorkspaceRef; here: string; mine: boolean; fallback: { x: number; y: number } }): JSX.Element {
  const key = spotKey(here, ws.id)
  const [spot, setSpot] = useState(() => readSpot(key) ?? fallback)
  const [g, setG] = useState<WorkspaceGlance | null>(null)
  useEffect(() => { let live = true; void workspaceGlance(ws).then((r) => { if (live) setG(r) }); return () => { live = false } }, [ws])
  const drag = useCanvasDrag({ x: spot.x, y: spot.y, onMove: (x, y) => { setSpot({ x, y }); saveSpot(key, { x, y }) }, onTap: () => { void openWorkspace(ws.id) } })

  const pct = g && g.tasksTotal ? Math.round((g.tasksDone / g.tasksTotal) * 100) : null
  const what = g ? (ws.scopes.length ? (g.shared.length ? g.shared.join(', ') : `${ws.scopes.length} card${ws.scopes.length > 1 ? 's' : ''}`) : `${g.projects} project${g.projects === 1 ? '' : 's'}`) : ''
  return (
    <div ref={drag.ref} className="wb-ws-card freeform-el" role="button" tabIndex={0} title={`Tap to open ${ws.name} · drag to move`}
      style={{ ...drag.style, left: spot.x, top: spot.y }} {...drag.handlers}
      onKeyDown={(e) => { if (e.key === 'Enter') void openWorkspace(ws.id) }}>
      <span className="wb-ws-kicker"><i />Workspace · {ws.role}{g?.members ? <em>{g.members} {g.members === 1 ? "person" : "people"}</em> : null}</span>
      <b>{ws.name}</b>
      <small>{mine ? 'your own workspace' : g?.owner ? `${ws.scopes.length ? 'shared with you' : 'run'} by ${g.owner}` : 'shared with you'}</small>
      {g && <span className="wb-ws-what">{ws.scopes.length ? 'You have: ' : ''}{what}</span>}
      {g && pct !== null && (
        <span className="wb-ws-prog"><span><i style={{ width: `${pct}%` }} /></span><em>{g.tasksDone}/{g.tasksTotal} · {pct}%</em></span>
      )}
      {g && <small className="wb-ws-when">{g.tasksTotal ? '' : 'no tasks yet · '}updated {ago(g.updatedAt)}</small>}
    </div>
  )
}
