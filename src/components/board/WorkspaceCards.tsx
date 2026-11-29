import { openWorkspace } from '@/services/cloud'
import { useSession } from '@/store/useSession'

const GAP = 300 // from one top card to the next, in board units

/**
 * The other workspaces you belong to, as cards beside this workspace's top card on the same canvas: tap one to go
 * into it, like opening a project. Each workspace's data stays its own (one is synced at a time); this only makes
 * moving between them part of the board instead of a trip to the side panel. Nothing shows with one workspace.
 */
export default function WorkspaceCards({ at }: { at: { x: number; y: number } }): JSX.Element | null {
  const { workspaces, workspaceId, user } = useSession()
  const others = workspaces.filter((w) => w.id !== workspaceId)
  if (!others.length) return null
  return (
    <>
      <div className="wb-ws-divider" style={{ left: at.x + GAP - 40, top: at.y - 30 }} aria-hidden />
      {others.map((w, i) => {
        const mine = w.id === user?.uid
        const reach = w.role === 'owner' ? 'yours' : w.scopes.length ? `shared with you · ${w.scopes.length} card${w.scopes.length > 1 ? 's' : ''}` : 'shared with you'
        return (
          <button key={w.id} className="wb-ws-card freeform-el" style={{ left: at.x + GAP * (i + 1), top: at.y }}
            title={`Open ${w.name}`} onClick={() => { void openWorkspace(w.id) }}>
            <span className="wb-ws-kicker"><i />Workspace · {w.role}</span>
            <b>{w.name}</b>
            <small>{mine ? 'your own workspace' : reach}</small>
          </button>
        )
      })}
    </>
  )
}
