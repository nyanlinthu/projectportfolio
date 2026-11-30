import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Shell from './ElementShell'
import { useLinks } from './LinkContext'
import { useEscape } from '@/hooks/useEscape'
import { DIAGRAM_LABEL, findLoops, Loop, project, starterDiagram } from '@/lib/diagram'
import { searchIndex } from '@/lib/search'
import { useElementStore } from '@/store/useElementStore'
import { DiagramEl, DiagramType, FishBone, FlowAspect, FlowPipe, FlowStage, LoopLink, LoopVar } from '@/types'

// Diagram elements: a fishbone, a causal loop diagram, or a 3D flow map, each drawn from its own data
// (lib/diagram.ts). On the board a diagram is a static preview; tapping it opens an overlay over the board (never a
// new screen) to look around, drill into a stage, and edit the data as lists. One renderer per type serves both.

const uid = (): string => Math.random().toString(36).slice(2, 9)
const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s)
/** ids of diagrams placed in this session that should open straight away to pick their type */
export const justPlaced = new Set<string>()

export function DiagramCard({ el, selected, onSelect }: { el: DiagramEl; selected: boolean; onSelect: (id: string | null) => void }): JSX.Element {
  const [open, setOpen] = useState(() => justPlaced.has(el.id))
  useEffect(() => { justPlaced.delete(el.id) }, [el.id])
  return (
    <Shell el={el} selected={selected} className="wb-diagram" resize="both" onTap={() => (selected ? setOpen(true) : onSelect(el.id))}>
      <div className="wb-page-head"><span>{DIAGRAM_LABEL[el.type]}</span></div>
      <div className="wb-page-title">{el.title || 'Untitled diagram'}</div>
      <div className="wb-diagram-preview"><DiagramView el={el} /></div>
      <button className="wb-page-open" onPointerDown={(e) => e.stopPropagation()} onClick={() => setOpen(true)}>Open ⤢</button>
      {open && createPortal(<DiagramPeek el={el} fresh={justPlaced.has(el.id) || isBlank(el)} onClose={() => setOpen(false)} />, document.body)}
    </Shell>
  )
}

const isBlank = (el: DiagramEl): boolean => !el.bones?.some((b) => b.causes.length) && !(el.vars?.length) && !(el.stages?.length) && !el.effect

/** The overlay: view (rotate, tap a stage) and edit (lists), over the board. */
function DiagramPeek({ el, fresh, onClose }: { el: DiagramEl; fresh: boolean; onClose: () => void }): JSX.Element {
  const update = useElementStore((s) => s.update)
  const [tab, setTab] = useState<'view' | 'edit'>(fresh ? 'edit' : 'view')
  const [choosing, setChoosing] = useState(fresh)
  useEscape(onClose)
  const set = (patch: Partial<DiagramEl>): void => update(el.id, patch)
  return (
    // React events bubble out of a portal to the card's own handlers (drag, tap): stop them at the overlay
    <div className="wb-peek-back" onPointerDown={(e) => { e.stopPropagation(); if (e.target === e.currentTarget) onClose() }}
      onPointerMove={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <section className="wb-peek wb-diagram-peek" role="dialog" aria-label={el.title || DIAGRAM_LABEL[el.type]}>
        <header className="wb-diagram-head">
          <span className="wb-kicker"><span>{DIAGRAM_LABEL[el.type]}</span></span>
          <div className="wb-diagram-tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'view'} onClick={() => setTab('view')}>View</button>
            <button role="tab" aria-selected={tab === 'edit'} onClick={() => setTab('edit')}>Edit</button>
          </div>
          <button className="wb-x" onClick={onClose} aria-label="Close">✕</button>
        </header>
        <input className="wb-peek-title" value={el.title} placeholder="Name this diagram" maxLength={120} aria-label="Title" onChange={(e) => set({ title: e.target.value })} />
        {choosing && (
          <div className="wb-diagram-choose">
            <span>What kind of diagram?</span>
            {(['fishbone', 'loops', 'flow'] as DiagramType[]).map((t) => (
              <button key={t} aria-pressed={el.type === t} onClick={() => { set({ bones: undefined, vars: undefined, arrows: undefined, stages: undefined, pipes: undefined, effect: undefined, loopNames: undefined, ...starterDiagram(t) }); setChoosing(false) }}>
                <b>{DIAGRAM_LABEL[t]}</b><small>{t === 'fishbone' ? 'Causes of one problem' : t === 'loops' ? 'What reinforces or balances what' : 'Stages, volumes, in 3D'}</small>
              </button>
            ))}
          </div>
        )}
        {tab === 'view' ? <DiagramView el={el} interactive onLeave={onClose} /> : <DiagramEditor el={el} set={set} />}
      </section>
    </div>
  )
}

/** One drawing per type, used for the board preview (static) and in the overlay (interactive). */
function DiagramView({ el, interactive, onLeave }: { el: DiagramEl; interactive?: boolean; onLeave?: () => void }): JSX.Element {
  if (el.type === 'fishbone') return <Fishbone el={el} interactive={interactive} />
  if (el.type === 'loops') return <Loops el={el} interactive={interactive} />
  return <Flow el={el} interactive={interactive} onLeave={onLeave} />
}

// ---- fishbone ------------------------------------------------------------------------------------------------

function Fishbone({ el, interactive }: { el: DiagramEl; interactive?: boolean }): JSX.Element {
  const bones = el.bones ?? []
  const cols = Math.max(1, Math.ceil(bones.length / 2))
  const spine = 210, x0 = 30, x1 = 790
  /** bones pair up (one above, one below the spine) in evenly spaced columns, head end on the right */
  const colX = (i: number): number => (cols === 1 ? 480 : 200 + (i * 560) / (cols - 1))
  return (
    <>
      <svg className="wb-fish" viewBox="0 0 1000 420" role="img" aria-label={`Fishbone: ${el.effect ?? ''}`}>
        <line x1={x0} y1={spine} x2={x1 + 10} y2={spine} className="wb-fish-spine" />
        <rect x={805} y={spine - 44} width={185} height={88} rx={8} className="wb-fish-head" />
        <foreignObject x={810} y={spine - 40} width={175} height={80}><div className="wb-fish-effect">{el.effect || 'Effect'}</div></foreignObject>
        {bones.map((b, i) => {
          const up = i % 2 === 0, bx = colX(Math.floor(i / 2)), yEnd = up ? 40 : 380, xEnd = bx - 110
          return (
            <g key={b.id}>
              <line x1={bx} y1={spine} x2={xEnd} y2={yEnd} className="wb-fish-bone" />
              <text x={xEnd} y={up ? yEnd - 12 : yEnd + 24} textAnchor="middle" className="wb-fish-name">{clip(b.name, 22)}</text>
              {b.causes.slice(0, 5).map((c, j) => {
                const f = (j + 1) / (Math.min(5, b.causes.length) + 1), px = bx + (xEnd - bx) * f, py = spine + (yEnd - spine) * f
                return <g key={c.id}><line x1={px} y1={py} x2={px + 40} y2={py} className="wb-fish-tick" /><text x={px + 44} y={py + 4} className="wb-fish-cause">{clip(c.text, 30)}</text></g>
              })}
              {b.causes.length > 5 && <text x={xEnd + 10} y={up ? yEnd + 4 : yEnd - 6} className="wb-fish-cause">+{b.causes.length - 5} more</text>}
            </g>
          )
        })}
      </svg>
      {interactive && (
        <ul className="wb-fish-outline" aria-label="Causes as a list">
          <li><b>{el.effect || 'Effect'}</b></li>
          {bones.map((b) => <li key={b.id}><span>{b.name}</span><ul>{b.causes.map((c) => <li key={c.id}>{c.text}</li>)}</ul></li>)}
        </ul>
      )}
    </>
  )
}

// ---- causal loops --------------------------------------------------------------------------------------------

function useSvgPoint(svg: React.RefObject<SVGSVGElement>): (e: { clientX: number; clientY: number }) => { x: number; y: number } {
  return (e) => {
    const s = svg.current, m = s?.getScreenCTM()
    if (!s || !m) return { x: 0, y: 0 }
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: p.x, y: p.y }
  }
}

function Loops({ el, interactive, editable, onMove }: { el: DiagramEl; interactive?: boolean; editable?: boolean; onMove?: (id: string, x: number, y: number) => void }): JSX.Element {
  const vars = el.vars ?? [], links = el.arrows ?? []
  const byId = new Map(vars.map((v) => [v.id, v]))
  const { loops, capped } = useMemo(() => findLoops(vars, links, el.loopNames), [vars, links, el.loopNames])
  const [hot, setHot] = useState<string | null>(null)
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null)
  const svg = useRef<SVGSVGElement>(null)
  const pt = useSvgPoint(svg)
  const pos = (v: LoopVar): { x: number; y: number } => (drag?.id === v.id ? drag : v)
  const hotLoop = loops.find((l) => l.key === hot)
  const inHot = (l: LoopLink): boolean => !!hotLoop && hotLoop.path.some((id, i) => id === l.from && hotLoop.path[(i + 1) % hotLoop.path.length] === l.to)
  return (
    <>
      <svg ref={svg} className={`wb-loops ${editable ? 'is-editable' : ''}`} viewBox="0 0 1000 600" role="img" aria-label="Causal loop diagram"
        onPointerMove={(e) => { if (drag) { const p = pt(e); setDrag({ id: drag.id, x: Math.max(60, Math.min(940, p.x)), y: Math.max(30, Math.min(570, p.y)) }) } }}
        onPointerUp={() => { if (drag && onMove) onMove(drag.id, Math.round(drag.x), Math.round(drag.y)); setDrag(null) }}>
        <defs>
          {['pos', 'neg', 'dim'].map((k) => <marker key={k} id={`wb-ah-${k}-${el.id}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" className={`wb-loops-ah is-${k}`} /></marker>)}
        </defs>
        {links.map((l) => {
          const a = byId.get(l.from), b = byId.get(l.to)
          if (!a || !b || a === b) return null
          const A = pos(a), B = pos(b), dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len
          const sx = A.x + ux * 60, sy = A.y + uy * 22, ex = B.x - ux * 62, ey = B.y - uy * 24, cx = (sx + ex) / 2 - uy * 34, cy = (sy + ey) / 2 + ux * 34
          const mx = 0.25 * sx + 0.5 * cx + 0.25 * ex, my = 0.25 * sy + 0.5 * cy + 0.25 * ey
          const k = hotLoop && !inHot(l) ? 'dim' : l.sign === '-' ? 'neg' : 'pos'
          return (
            <g key={l.id} className={`wb-loops-link is-${k}`}>
              <path d={`M${sx},${sy} Q${cx},${cy} ${ex},${ey}`} markerEnd={`url(#wb-ah-${k}-${el.id})`} />
              <circle cx={mx} cy={my} r={11} /><text x={mx} y={my + 5} textAnchor="middle">{l.sign === '-' ? '−' : '+'}</text>
            </g>
          )
        })}
        {loops.map((l) => {
          const ps = l.path.map((id) => pos(byId.get(id)!)), cx = ps.reduce((s, p) => s + p.x, 0) / ps.length, cy = ps.reduce((s, p) => s + p.y, 0) / ps.length
          return <g key={l.key} className={`wb-loops-mark is-${l.kind} ${hot && hot !== l.key ? 'is-dim' : ''}`} onClick={() => interactive && setHot(hot === l.key ? null : l.key)}>
            <circle cx={cx} cy={cy} r={19} /><text x={cx} y={cy + 5} textAnchor="middle">{l.label}</text></g>
        })}
        {vars.map((v) => {
          const p = pos(v), w = Math.max(110, v.name.length * 9.5 + 24)
          return (
            <g key={v.id} className={`wb-loops-var ${v.bad ? 'is-bad' : ''}`}
              onPointerDown={(e) => { if (!editable) return; e.stopPropagation(); (e.currentTarget.ownerSVGElement as SVGSVGElement).setPointerCapture(e.pointerId); setDrag({ id: v.id, x: v.x, y: v.y }) }}>
              <rect x={p.x - w / 2} y={p.y - 21} width={w} height={42} rx={21} /><text x={p.x} y={p.y + 6} textAnchor="middle">{clip(v.name, 26)}</text>
            </g>
          )
        })}
      </svg>
      {interactive && <LoopList loops={loops} capped={capped} vars={byId} hot={hot} onHot={setHot} />}
      {editable && <p className="wb-diagram-hint">Drag a variable to move it. Loops and whether each one reinforces (R) or balances (B) are worked out from the links: an odd number of − links makes a loop balancing.</p>}
    </>
  )
}

function LoopList({ loops, capped, vars, hot, onHot, names, onName }: { loops: Loop[]; capped: boolean; vars: Map<string, LoopVar>; hot: string | null; onHot: (k: string | null) => void
  names?: boolean; onName?: (key: string, name: string) => void }): JSX.Element {
  if (!loops.length) return <p className="wb-diagram-hint">No loops yet: a loop is a chain of links that comes back to where it started.</p>
  return (
    <ul className="wb-loops-list">
      {loops.map((l) => (
        <li key={l.key} className={hot === l.key ? 'is-hot' : ''}>
          <button className={`wb-loops-tag is-${l.kind}`} onClick={() => onHot(hot === l.key ? null : l.key)} aria-pressed={hot === l.key}>{l.label}</button>
          <div>
            {names && onName
              ? <input value={l.name ?? ''} placeholder={l.kind === 'R' ? 'Name this reinforcing loop' : 'Name this balancing loop'} maxLength={60} onChange={(e) => onName(l.key, e.target.value)} />
              : <b>{l.name ?? (l.kind === 'R' ? 'Reinforcing' : 'Balancing')}</b>}
            <small>{[...l.path, l.path[0]].map((id) => vars.get(id)?.name ?? '?').join(' → ')}</small>
          </div>
        </li>
      ))}
      {capped && <li className="wb-diagram-hint">Showing the first {loops.length} loops; there are more.</li>}
    </ul>
  )
}

// ---- 3D flow map ---------------------------------------------------------------------------------------------

const UNIT = 26 // px per world unit
function Flow({ el, interactive, onLeave }: { el: DiagramEl; interactive?: boolean; onLeave?: () => void }): JSX.Element {
  const stages = el.stages ?? [], pipes = el.pipes ?? []
  const [yaw, setYaw] = useState(-0.45), [pitch, setPitch] = useState(0.22)
  const [phase, setPhase] = useState(9)
  const [pick, setPick] = useState<string | null>(null)
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null)
  const phases = [...new Set(stages.map((s) => s.phase ?? 1))].sort()
  const shown = (p?: number): boolean => (p ?? 1) <= phase
  const P = new Map(stages.map((s) => [s.id, project({ x: s.x, y: s.y, z: s.z }, yaw, pitch)]))
  const items: { depth: number; node: JSX.Element }[] = []
  for (const p of pipes) {
    const a = P.get(p.from), b = P.get(p.to)
    if (!a || !b || !shown(p.phase)) continue
    const w = (4 + Math.max(0, Math.min(1, p.weight)) * 30) * ((a.scale + b.scale) / 2)
    items.push({ depth: (a.depth + b.depth) / 2 - 0.01, node: <line key={p.id} x1={a.x * UNIT} y1={a.y * UNIT} x2={b.x * UNIT} y2={b.y * UNIT} strokeWidth={w}
      className={`wb-flow-pipe ${pick && pick !== p.from && pick !== p.to ? 'is-dim' : ''}`} style={{ stroke: p.color ?? stageOf(stages, p.from)?.color ?? '#7FB3D5' }} /> })
  }
  for (const s of stages) {
    const q = P.get(s.id)!
    if (!shown(s.phase)) continue
    const r = 11 * q.scale, left = q.x < 0
    items.push({ depth: q.depth, node: (
      <g key={s.id} className={`wb-flow-stage ${pick === s.id ? 'is-on' : ''} ${(s.phase ?? 1) > 1 ? 'is-later' : ''}`} onClick={() => interactive && !drag.current?.moved && setPick(pick === s.id ? null : s.id)}>
        <circle cx={q.x * UNIT} cy={q.y * UNIT} r={r} style={{ fill: s.color ?? '#C9A64B' }} />
        <text x={q.x * UNIT + (left ? -r - 6 : r + 6)} y={q.y * UNIT + 4} textAnchor={left ? 'end' : 'start'}>{clip(s.name, 28)}</text>
        {s.sub && <text x={q.x * UNIT + (left ? -r - 6 : r + 6)} y={q.y * UNIT + 17} textAnchor={left ? 'end' : 'start'} className="wb-flow-sub">{clip(s.sub, 30)}</text>}
      </g>) })
  }
  items.sort((a, b) => a.depth - b.depth)
  const picked = stages.find((s) => s.id === pick)
  return (
    <div className={`wb-flow ${interactive ? 'is-live' : ''}`}>
      <svg viewBox="-340 -300 680 590" role="img" aria-label="Flow map"
        onPointerDown={(e) => { if (!interactive) return; drag.current = { x: e.clientX, y: e.clientY, moved: false } }}
        onPointerMove={(e) => {
          const d = drag.current; if (!d) return
          const dx = e.clientX - d.x, dy = e.clientY - d.y
          if (!d.moved && Math.hypot(dx, dy) < 4) return
          // capture only once it is a drag: capturing on press would steal the tap from the stage under the finger
          if (!d.moved) e.currentTarget.setPointerCapture(e.pointerId)
          d.moved = true; d.x = e.clientX; d.y = e.clientY
          setYaw((v) => v + dx * 0.01); setPitch((v) => Math.max(-1.2, Math.min(1.2, v + dy * 0.008)))
        }}
        onPointerUp={() => { setTimeout(() => { drag.current = null }, 0) }}>
        {items.map((i) => i.node)}
      </svg>
      {interactive && (
        <div className="wb-flow-tools">
          {phases.length > 1 && phases.map((p) => <button key={p} aria-pressed={phase === p || (p === phases[phases.length - 1] && phase >= p)} onClick={() => setPhase(p === phases[phases.length - 1] ? 9 : p)}>{p === phases[0] ? `Phase ${p}` : `+ Phase ${p}`}</button>)}
          <button onClick={() => { setYaw(-0.45); setPitch(0.22) }}>Reset view</button>
          <span className="wb-diagram-hint">Drag to turn it · tap a stage · width = volume</span>
        </div>
      )}
      {interactive && picked && <StageDetail stage={picked} pipes={pipes} stages={stages} onPick={setPick} onLeave={onLeave} />}
    </div>
  )
}
const stageOf = (stages: FlowStage[], id: string): FlowStage | undefined => stages.find((s) => s.id === id)

/** What a tapped stage is: its note, where it comes from and goes to, and the aspects that open plans and pages. */
function StageDetail({ stage, pipes, stages, onPick, onLeave }: { stage: FlowStage; pipes: FlowPipe[]; stages: FlowStage[]; onPick: (id: string) => void; onLeave?: () => void }): JSX.Element {
  const { byKey, goTo } = useLinks()
  const from = pipes.filter((p) => p.to === stage.id).map((p) => stageOf(stages, p.from)).filter(Boolean) as FlowStage[]
  const to = pipes.filter((p) => p.from === stage.id).map((p) => stageOf(stages, p.to)).filter(Boolean) as FlowStage[]
  return (
    <aside className="wb-flow-detail" aria-label={stage.name}>
      {stage.tag && <span className="wb-kicker"><span>{stage.tag}</span></span>}
      <h3>{stage.name}{stage.sub && <small>{stage.sub}</small>}</h3>
      {stage.note && <p>{stage.note}</p>}
      {(from.length > 0 || to.length > 0) && (
        <div className="wb-flow-hops">
          {from.length > 0 && <div><span>From</span>{from.map((s) => <button key={s.id} className="wb-linkchip" onClick={() => onPick(s.id)}>{s.name}</button>)}</div>}
          {to.length > 0 && <div><span>To</span>{to.map((s) => <button key={s.id} className="wb-linkchip" onClick={() => onPick(s.id)}>{s.name}</button>)}</div>}
        </div>
      )}
      {(stage.aspects ?? []).map((a) => {
        const hit = a.key ? byKey.get(a.key) : undefined
        return (
          <div key={a.id} className="wb-flow-aspect">
            <b>{a.label}</b><p>{a.text}</p>
            {hit && <button className="wb-flow-go" onClick={() => { onLeave?.(); goTo(hit) }}>Open {clip(hit.title, 40)} →</button>}
          </div>
        )
      })}
    </aside>
  )
}

// ---- editing: plain lists ------------------------------------------------------------------------------------

function DiagramEditor({ el, set }: { el: DiagramEl; set: (p: Partial<DiagramEl>) => void }): JSX.Element {
  if (el.type === 'fishbone') return <FishEditor el={el} set={set} />
  if (el.type === 'loops') return <LoopsEditor el={el} set={set} />
  return <FlowEditor el={el} set={set} />
}

const X = ({ onClick, label }: { onClick: () => void; label: string }): JSX.Element => <button className="wb-diagram-x" onClick={onClick} aria-label={label} title={label}>✕</button>

function FishEditor({ el, set }: { el: DiagramEl; set: (p: Partial<DiagramEl>) => void }): JSX.Element {
  const bones = el.bones ?? []
  const setBone = (id: string, f: (b: FishBone) => FishBone | null): void => set({ bones: bones.map((b) => (b.id === id ? f(b) : b)).filter(Boolean) as FishBone[] })
  return (
    <div className="wb-diagram-edit">
      <label className="wb-diagram-field"><span>Effect (the problem)</span><input value={el.effect ?? ''} onChange={(e) => set({ effect: e.target.value })} /></label>
      {bones.map((b) => (
        <fieldset key={b.id} className="wb-diagram-group">
          <div className="wb-diagram-row"><input className="is-strong" value={b.name} placeholder="Cause group" onChange={(e) => setBone(b.id, (x) => ({ ...x, name: e.target.value }))} /><X label="Remove group" onClick={() => setBone(b.id, () => null)} /></div>
          {b.causes.map((c) => (
            <div key={c.id} className="wb-diagram-row is-sub">
              <input value={c.text} placeholder="Cause" onChange={(e) => setBone(b.id, (x) => ({ ...x, causes: x.causes.map((y) => (y.id === c.id ? { ...y, text: e.target.value } : y)) }))} />
              <X label="Remove cause" onClick={() => setBone(b.id, (x) => ({ ...x, causes: x.causes.filter((y) => y.id !== c.id) }))} />
            </div>
          ))}
          <button className="wb-diagram-add" onClick={() => setBone(b.id, (x) => ({ ...x, causes: [...x.causes, { id: uid(), text: '' }] }))}>+ Cause</button>
        </fieldset>
      ))}
      <button className="wb-diagram-add" onClick={() => set({ bones: [...bones, { id: uid(), name: '', causes: [] }] })}>+ Cause group</button>
    </div>
  )
}

function LoopsEditor({ el, set }: { el: DiagramEl; set: (p: Partial<DiagramEl>) => void }): JSX.Element {
  const vars = el.vars ?? [], links = el.arrows ?? []
  const byId = new Map(vars.map((v) => [v.id, v]))
  const { loops, capped } = useMemo(() => findLoops(vars, links, el.loopNames), [vars, links, el.loopNames])
  const [hot, setHot] = useState<string | null>(null)
  const setVar = (id: string, p: Partial<LoopVar>): void => set({ vars: vars.map((v) => (v.id === id ? { ...v, ...p } : v)) })
  const setLink = (id: string, p: Partial<LoopLink>): void => set({ arrows: links.map((l) => (l.id === id ? { ...l, ...p } : l)) })
  return (
    <div className="wb-diagram-edit">
      <Loops el={el} editable onMove={(id, x, y) => setVar(id, { x, y })} />
      <div className="wb-kicker"><span>Loops (found from the links)</span></div>
      <LoopList loops={loops} capped={capped} vars={byId} hot={hot} onHot={setHot} names onName={(k, n) => set({ loopNames: { ...(el.loopNames ?? {}), [k]: n } })} />
      <div className="wb-kicker"><span>Variables</span></div>
      {vars.map((v) => (
        <div key={v.id} className="wb-diagram-row">
          <input value={v.name} placeholder="Variable" onChange={(e) => setVar(v.id, { name: e.target.value })} />
          <label className="wb-diagram-check"><input type="checkbox" checked={!!v.bad} onChange={(e) => setVar(v.id, { bad: e.target.checked || undefined })} />drain</label>
          <X label="Remove variable" onClick={() => set({ vars: vars.filter((x) => x.id !== v.id), arrows: links.filter((l) => l.from !== v.id && l.to !== v.id) })} />
        </div>
      ))}
      <button className="wb-diagram-add" onClick={() => set({ vars: [...vars, { id: uid(), name: '', x: 500, y: 300 }] })}>+ Variable</button>
      <div className="wb-kicker"><span>Links: more of A means more (+) or less (−) of B</span></div>
      {links.map((l) => (
        <div key={l.id} className="wb-diagram-row">
          <select value={l.from} onChange={(e) => setLink(l.id, { from: e.target.value })} aria-label="From">{vars.map((v) => <option key={v.id} value={v.id}>{v.name || '…'}</option>)}</select>
          <button className={`wb-diagram-sign is-${l.sign === '-' ? 'neg' : 'pos'}`} onClick={() => setLink(l.id, { sign: l.sign === '-' ? '+' : '-' })} aria-label="Flip sign">{l.sign === '-' ? '−' : '+'}</button>
          <select value={l.to} onChange={(e) => setLink(l.id, { to: e.target.value })} aria-label="To">{vars.map((v) => <option key={v.id} value={v.id}>{v.name || '…'}</option>)}</select>
          <X label="Remove link" onClick={() => set({ arrows: links.filter((x) => x.id !== l.id) })} />
        </div>
      ))}
      {vars.length >= 2 && <button className="wb-diagram-add" onClick={() => set({ arrows: [...links, { id: uid(), from: vars[0].id, to: vars[1].id, sign: '+' }] })}>+ Link</button>}
    </div>
  )
}

function FlowEditor({ el, set }: { el: DiagramEl; set: (p: Partial<DiagramEl>) => void }): JSX.Element {
  const stages = el.stages ?? [], pipes = el.pipes ?? []
  const setStage = (id: string, p: Partial<FlowStage>): void => set({ stages: stages.map((s) => (s.id === id ? { ...s, ...p } : s)) })
  const setPipe = (id: string, p: Partial<FlowPipe>): void => set({ pipes: pipes.map((x) => (x.id === id ? { ...x, ...p } : x)) })
  const num = (v: string): number => (Number.isFinite(Number(v)) ? Number(v) : 0)
  return (
    <div className="wb-diagram-edit">
      <div className="wb-kicker"><span>Stages: level = height (bottom → top), across = left/right, depth = front/back</span></div>
      {stages.map((s) => (
        <fieldset key={s.id} className="wb-diagram-group">
          <div className="wb-diagram-row"><input className="is-strong" value={s.name} placeholder="Stage" onChange={(e) => setStage(s.id, { name: e.target.value })} />
            <X label="Remove stage" onClick={() => set({ stages: stages.filter((x) => x.id !== s.id), pipes: pipes.filter((p) => p.from !== s.id && p.to !== s.id) })} /></div>
          <div className="wb-diagram-row is-sub">
            <input value={s.sub ?? ''} placeholder="Volume / note under the name" onChange={(e) => setStage(s.id, { sub: e.target.value || undefined })} />
            <input value={s.tag ?? ''} placeholder="Tag (e.g. Stage 2 · Evaluate)" onChange={(e) => setStage(s.id, { tag: e.target.value || undefined })} />
          </div>
          <div className="wb-diagram-row is-sub is-nums">
            <label>Level<input type="number" step="0.5" value={s.y} onChange={(e) => setStage(s.id, { y: num(e.target.value) })} /></label>
            <label>Across<input type="number" step="0.5" value={s.x} onChange={(e) => setStage(s.id, { x: num(e.target.value) })} /></label>
            <label>Depth<input type="number" step="0.5" value={s.z} onChange={(e) => setStage(s.id, { z: num(e.target.value) })} /></label>
            <label>Phase<input type="number" min="1" max="9" value={s.phase ?? 1} onChange={(e) => setStage(s.id, { phase: Math.max(1, num(e.target.value)) })} /></label>
            <label>Colour<input type="color" value={s.color ?? '#C9A64B'} onChange={(e) => setStage(s.id, { color: e.target.value })} /></label>
          </div>
          <textarea className="wb-diagram-note" value={s.note ?? ''} placeholder="What happens here" rows={2} onChange={(e) => setStage(s.id, { note: e.target.value || undefined })} />
          <AspectsEditor aspects={s.aspects ?? []} onChange={(aspects) => setStage(s.id, { aspects })} />
        </fieldset>
      ))}
      <button className="wb-diagram-add" onClick={() => set({ stages: [...stages, { id: uid(), name: '', x: 0, y: (stages.length ? Math.max(...stages.map((s) => s.y)) + 2 : 0), z: 0 }] })}>+ Stage</button>
      <div className="wb-kicker"><span>Pipes: width = how many go this way</span></div>
      {pipes.map((p) => (
        <div key={p.id} className="wb-diagram-row">
          <select value={p.from} onChange={(e) => setPipe(p.id, { from: e.target.value })} aria-label="From">{stages.map((s) => <option key={s.id} value={s.id}>{s.name || '…'}</option>)}</select>
          <span aria-hidden>→</span>
          <select value={p.to} onChange={(e) => setPipe(p.id, { to: e.target.value })} aria-label="To">{stages.map((s) => <option key={s.id} value={s.id}>{s.name || '…'}</option>)}</select>
          <input type="range" min="0" max="1" step="0.02" value={p.weight} aria-label="Volume" onChange={(e) => setPipe(p.id, { weight: num(e.target.value) })} />
          <X label="Remove pipe" onClick={() => set({ pipes: pipes.filter((x) => x.id !== p.id) })} />
        </div>
      ))}
      {stages.length >= 2 && <button className="wb-diagram-add" onClick={() => set({ pipes: [...pipes, { id: uid(), from: stages[0].id, to: stages[1].id, weight: 0.3 }] })}>+ Pipe</button>}
    </div>
  )
}

/** A stage's aspects: a label, a line of text, and optionally a link to anything searchable (a plan, a page, a card). */
function AspectsEditor({ aspects, onChange }: { aspects: FlowAspect[]; onChange: (a: FlowAspect[]) => void }): JSX.Element {
  const { index, byKey } = useLinks()
  const [finding, setFinding] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const hits = useMemo(() => (q.trim() ? searchIndex(index, q, 6) : []), [index, q])
  const setA = (id: string, p: Partial<FlowAspect>): void => onChange(aspects.map((a) => (a.id === id ? { ...a, ...p } : a)))
  return (
    <div className="wb-diagram-aspects">
      {aspects.map((a) => (
        <div key={a.id} className="wb-diagram-aspect">
          <div className="wb-diagram-row is-sub">
            <input className="is-label" value={a.label} placeholder="Aspect" onChange={(e) => setA(a.id, { label: e.target.value })} />
            {a.key ? <button className="wb-linkchip" onClick={() => setA(a.id, { key: undefined })} title="Remove the link">{clip(byKey.get(a.key)?.title ?? 'missing', 28)} ✕</button>
              : <button className="wb-diagram-add" onClick={() => { setFinding(a.id); setQ('') }}>Link…</button>}
            <X label="Remove aspect" onClick={() => onChange(aspects.filter((x) => x.id !== a.id))} />
          </div>
          <input value={a.text} placeholder="What it means at this stage" onChange={(e) => setA(a.id, { text: e.target.value })} />
          {finding === a.id && (
            <div className="wb-diagram-find">
              <input autoFocus value={q} placeholder="Search plans, pages, cards…" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setFinding(null) } }} />
              {hits.map((h) => <button key={h.key} onClick={() => { setA(a.id, { key: h.key }); setFinding(null) }}><i>{h.kind}</i> {h.title}</button>)}
            </div>
          )}
        </div>
      ))}
      <button className="wb-diagram-add" onClick={() => onChange([...aspects, { id: uid(), label: '', text: '' }])}>+ Aspect</button>
    </div>
  )
}
