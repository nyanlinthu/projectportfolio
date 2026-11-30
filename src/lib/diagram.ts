import { DiagramEl, DiagramType, LoopLink, LoopVar } from '@/types'

// Pure maths for diagram elements (components/board/Diagram.tsx): loops in a causal loop diagram and the 3D
// projection of a flow map. Covered by npm test.

// ---- causal loops ----------------------------------------------------------------------------------------------

export interface Loop {
  /** stable identity: the cycle written from its smallest variable id, so a name survives other edits */
  key: string
  /** variable ids in order, first = smallest id; the loop closes back to it */
  path: string[]
  /** R = reinforcing (an even number of − links), B = balancing (odd) */
  kind: 'R' | 'B'
  /** "R1", "B2"…: numbered by key within its kind, so adding a link elsewhere never renumbers a loop */
  label: string
  name?: string
}

export const loopKey = (path: string[]): string => path.join('>')

/**
 * Every elementary cycle (no variable twice), found by walking from each variable only to variables with a larger
 * id than the start: each cycle is found exactly once, from its smallest id. Stops at `cap` (cycle counts grow
 * combinatorially on dense graphs); `capped` says the list is incomplete.
 */
export function findLoops(vars: LoopVar[], links: LoopLink[], names: Record<string, string> = {}, cap = 50): { loops: Loop[]; capped: boolean } {
  const ids = new Set(vars.map((v) => v.id))
  const out = new Map<string, LoopLink[]>()
  for (const l of links) if (ids.has(l.from) && ids.has(l.to) && l.from !== l.to) (out.get(l.from) ?? out.set(l.from, []).get(l.from)!).push(l)
  const found: { path: string[]; neg: number }[] = []
  let capped = false
  const order = [...ids].sort()
  for (const start of order) {
    const path = [start], on = new Set([start])
    const walk = (at: string, neg: number): void => {
      for (const l of out.get(at) ?? []) {
        if (capped) return
        const n = neg + (l.sign === '-' ? 1 : 0)
        if (l.to === start) { found.push({ path: [...path], neg: n }); if (found.length >= cap) capped = true; continue }
        if (on.has(l.to) || l.to < start) continue
        path.push(l.to); on.add(l.to); walk(l.to, n); path.pop(); on.delete(l.to)
      }
    }
    walk(start, 0)
    if (capped) break
  }
  // two parallel links with different signs make two loops over the same variables: keep both, keyed apart
  const seen = new Map<string, number>()
  const loops = found.map(({ path, neg }) => {
    let key = loopKey(path)
    const n = seen.get(key) ?? 0; seen.set(key, n + 1)
    if (n) key += `#${n}`
    return { key, path, kind: (neg % 2 ? 'B' : 'R') as 'R' | 'B', label: '', name: undefined as string | undefined }
  }).sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  const count = { R: 0, B: 0 }
  for (const l of loops) { l.label = `${l.kind}${++count[l.kind]}`; l.name = names[l.key] || undefined }
  return { loops, capped }
}

// ---- 3D projection -------------------------------------------------------------------------------------------

export interface P3 { x: number; y: number; z: number }
export interface P2 { x: number; y: number; /** larger = nearer the viewer */ depth: number; scale: number }

/**
 * Turn around the vertical axis by `yaw`, tilt by `pitch` (radians), then a gentle perspective. Screen y grows
 * downwards, world y grows upwards. `dist` is the camera distance in world units.
 */
export function project(p: P3, yaw: number, pitch: number, dist = 40): P2 {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch)
  const x1 = p.x * cy + p.z * sy, z1 = -p.x * sy + p.z * cy
  const y2 = p.y * cp - z1 * sp, z2 = p.y * sp + z1 * cp
  const scale = dist / (dist - z2)
  return { x: x1 * scale, y: -y2 * scale, depth: z2, scale }
}

// ---- new diagrams --------------------------------------------------------------------------------------------

const uid = (): string => Math.random().toString(36).slice(2, 9)
export const DIAGRAM_LABEL: Record<DiagramType, string> = { fishbone: 'Fishbone', loops: 'Causal loops', flow: 'Flow map' }

/** What a freshly placed diagram of each type holds: enough to show the idea, all of it editable. */
export function starterDiagram(type: DiagramType): Pick<DiagramEl, 'type' | 'title' | 'effect' | 'bones' | 'vars' | 'arrows' | 'stages' | 'pipes'> {
  if (type === 'fishbone') {
    return { type, title: 'Why does it happen?', effect: 'The problem', bones: ['People', 'Process', 'Tools', 'Money'].map((name) => ({ id: uid(), name, causes: [] })) }
  }
  if (type === 'loops') {
    const a = uid(), b = uid(), c = uid()
    return { type, title: 'What keeps it going?', vars: [{ id: a, name: 'Quality', x: 300, y: 120 }, { id: b, name: 'Users', x: 650, y: 260 }, { id: c, name: 'Revenue', x: 300, y: 420 }],
      arrows: [{ id: uid(), from: a, to: b, sign: '+' }, { id: uid(), from: b, to: c, sign: '+' }, { id: uid(), from: c, to: a, sign: '+' }] }
  }
  const s1 = uid(), s2 = uid(), s3 = uid()
  return { type, title: 'Pipeline', stages: [{ id: s1, name: 'Entry', x: 0, y: -5, z: 0 }, { id: s2, name: 'Develop', x: 0, y: 0, z: 0 }, { id: s3, name: 'Outcome', x: 0, y: 5, z: 0 }],
    pipes: [{ id: uid(), from: s1, to: s2, weight: 0.6 }, { id: uid(), from: s2, to: s3, weight: 0.3 }] }
}

/** Every piece of text in a diagram, for search and the agent. */
export function diagramTexts(d: DiagramEl): { id: string; kind: string; text: string; extra?: string }[] {
  const out: { id: string; kind: string; text: string; extra?: string }[] = []
  if (d.effect) out.push({ id: 'effect', kind: 'Fishbone effect', text: d.effect })
  for (const b of d.bones ?? []) {
    if (b.name) out.push({ id: b.id, kind: 'Fishbone cause group', text: b.name })
    for (const c of b.causes) if (c.text) out.push({ id: c.id, kind: 'Fishbone cause', text: c.text, extra: b.name })
  }
  for (const v of d.vars ?? []) if (v.name) out.push({ id: v.id, kind: 'Loop variable', text: v.name })
  for (const [k, n] of Object.entries(d.loopNames ?? {})) if (n) out.push({ id: `loop~${k}`, kind: 'Loop', text: n })
  for (const s of d.stages ?? []) {
    if (s.name) out.push({ id: s.id, kind: 'Flow stage', text: s.name, extra: [s.sub, s.tag, s.note].filter(Boolean).join(' ') })
    for (const a of s.aspects ?? []) out.push({ id: a.id, kind: 'Flow aspect', text: `${s.name}: ${a.label}`, extra: a.text })
  }
  return out
}

/**
 * Check a diagram written by an agent (or anyone outside the UI): every list item has a string id, references
 * point at items that exist. Returns the problems; empty = fine. The renderer also tolerates bad data.
 */
export function diagramProblems(d: Partial<DiagramEl>): string[] {
  const p: string[] = []
  const ids = (xs: { id?: unknown }[] | undefined, what: string): Set<string> => {
    const s = new Set<string>()
    for (const x of xs ?? []) { if (typeof x?.id !== 'string' || !x.id) p.push(`${what} without an id`); else if (s.has(x.id)) p.push(`${what} id "${x.id}" used twice`); else s.add(x.id) }
    return s
  }
  if (d.type && !['fishbone', 'loops', 'flow'].includes(d.type)) p.push(`unknown type "${d.type}"`)
  ids(d.bones, 'bone'); for (const b of d.bones ?? []) ids(b.causes, 'cause')
  const v = ids(d.vars, 'variable')
  for (const l of d.arrows ?? []) { if (!v.has(l.from) || !v.has(l.to)) p.push(`link ${l.id} points at a missing variable`); if (l.sign !== '+' && l.sign !== '-') p.push(`link ${l.id} sign must be + or -`) }
  ids(d.arrows, 'link')
  const s = ids(d.stages, 'stage'); for (const st of d.stages ?? []) ids(st.aspects, 'aspect')
  for (const x of d.pipes ?? []) if (!s.has(x.from) || !s.has(x.to)) p.push(`pipe ${x.id} points at a missing stage`)
  ids(d.pipes, 'pipe')
  return p
}
