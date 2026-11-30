import { useMemo, useState } from 'react'
import { ChevronLeft, FileText, ListChecks, Network, Table2 } from 'lucide-react'
import { isStarted, Plan, plansOf, templateOf } from '@/lib/pmkit'
import { BoardElement, BoardNode } from '@/types'

// Inside a project, the plans that have something in them are listed down the left of the board, so people can
// see what exists without hunting for the ▤ chip. Plans nobody has started stay out of the list (one line says how
// many there are). Tapping one opens it in the Plans sheet over the board. Folds to a tab; remembered per browser.

const KEY = 'pp.planRail'
/** open by default on wide screens; on a phone it starts folded so the board stays usable */
const read = (): boolean => { let v: string | null = null; try { v = localStorage.getItem(KEY) } catch { /* private mode */ } return v ? v === 'open' : window.innerWidth > 640 }
const save = (open: boolean): void => { try { localStorage.setItem(KEY, open ? 'open' : 'closed') } catch { /* private mode */ } }

const iconOf = (p: Plan): JSX.Element => p.kit === 'orgchart' ? <Network size={15} /> : p.kind === 'table' ? <Table2 size={15} /> : p.kind === 'checklist' ? <ListChecks size={15} /> : <FileText size={15} />

export default function PlanRail({ project, elements, onOpen, onAll }: { project: BoardNode; elements: BoardElement[]; onOpen: (planId: string) => void; onAll: () => void }): JSX.Element | null {
  const [open, setOpen] = useState(read)
  const plans = useMemo(() => plansOf(project.id, elements), [project.id, elements])
  const active = plans.filter(isStarted)
  const toggle = (v: boolean): void => { setOpen(v); save(v) }
  if (!plans.length) return null
  if (!open) return <button className="wb-rail-tab" onClick={() => toggle(true)} title="Show this project's plans">▤ Plans · {active.length}</button>
  return (
    <nav className="wb-rail" aria-label={`Plans of ${project.title}`}>
      <div className="wb-rail-head">
        <span className="wb-kicker"><span>Project plans</span></span>
        <button className="wb-rail-fold" onClick={() => toggle(false)} aria-label="Hide the plans list" title="Hide"><ChevronLeft size={16} /></button>
      </div>
      <ul>
        {active.map((p) => {
          const t = templateOf(p.kit)
          return (
            <li key={p.id}>
              <button onClick={() => onOpen(p.id)} title={t?.hint}>
                {iconOf(p)}<span>{('title' in p && p.title) || t?.title}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {active.length === 0 && <p className="wb-rail-note">Nothing written in any plan yet.</p>}
      <button className="wb-rail-all" onClick={onAll}>{plans.length > active.length ? `${plans.length - active.length} empty · all plans` : 'All plans'} →</button>
    </nav>
  )
}
