import { rollup } from 'canvas-kit'
import type { Health, RollupResult, RPortfolio, RTask, Status, TaskState } from 'canvas-kit'
import { BoardNode, NodeKind, Priority } from '@/types'

// Single source for how the flat whiteboard maps onto canvas-kit's roll-up engine, and for the labels/colours
// every view shows. Views must not recompute progress themselves.

export const HEALTH_COLOR: Record<Health, string> = { 'on-track': '#92A524', 'at-risk': '#D9822B', blocked: '#C0392B' }
export const HEALTH_LABEL: Record<Health, string> = { 'on-track': 'On track', 'at-risk': 'At risk', blocked: 'Blocked' }
export const STATE_COLOR: Record<TaskState, string> = {
  done: '#92A524', doing: '#C9A64B', ready: '#F5EFE2', waiting: '#8A93A6', blocked: '#C0392B', 'out-of-sequence': '#D9822B', late: '#D9822B',
}
export const STATE_LABEL: Record<TaskState, string> = {
  done: 'Done', doing: 'Doing', ready: 'To do', waiting: 'Waiting', blocked: 'Blocked', 'out-of-sequence': 'Out of sequence', late: 'Late',
}
export const STATUSES: { id: Status; name: string; color: string }[] = [
  { id: 'backlog', name: 'To do', color: '#8A93A6' },
  { id: 'doing', name: 'Doing', color: '#C9A64B' },
  { id: 'blocked', name: 'Blocked', color: '#C0392B' },
  { id: 'done', name: 'Done', color: '#92A524' },
]
/** The Eisenhower matrix, left to right. `hint` is the urgent/important reading of each. */
export const PRIORITIES: { id: Priority; name: string; hint: string; color: string }[] = [
  { id: 'urgent', name: 'Urgent · must do', hint: 'Urgent and important', color: '#E5574F' },
  { id: 'plan', name: 'Plan', hint: 'Important, not urgent', color: '#E8C96A' },
  { id: 'delegate', name: 'Delegate', hint: 'Urgent, not important', color: '#6FA8DC' },
  { id: 'defer', name: 'Defer', hint: 'Neither, for later', color: '#6FBF73' },
]
/**
 * A project's Eisenhower priority and its swimlane are one choice on its parent's board: the four priority lanes
 * are named after PRIORITIES. Setting the priority puts the project in that lane (and makes the four lanes, in
 * order, ahead of any others); dropping it into a priority lane sets the priority; moving it out of one clears it.
 * Returns the node changes to merge in; {} when nothing follows.
 */
export const DONE_LANE = 'Done'
export const PRIORITY_LANES = [...PRIORITIES.map((p) => p.name), DONE_LANE]
/** The colour of a priority lane (the matrix's colours, Done = the done status), else undefined. */
export const laneColor = (name: string): string | undefined =>
  PRIORITIES.find((p) => p.name === name)?.color ?? (name === DONE_LANE ? STATUSES.find((s) => s.id === 'done')?.color : undefined)
export function priorityLaneSync(nodes: Record<string, BoardNode>, id: string, patch: Partial<BoardNode>): Record<string, Partial<BoardNode>> {
  const n = nodes[id]
  if (!n || n.kind !== 'project') return {}
  const out: Record<string, Partial<BoardNode>> = {}
  if ('priority' in patch) {
    const lane = PRIORITIES.find((p) => p.id === patch.priority)?.name
    if (lane) {
      out[id] = { lane }
      const parent = n.parentId ? nodes[n.parentId] : undefined
      const have = parent?.lanes ?? []
      if (parent && !PRIORITY_LANES.every((l) => have.includes(l))) out[parent.id] = { lanes: [...PRIORITY_LANES, ...have.filter((l) => !PRIORITY_LANES.includes(l))] }
    } else if (n.lane && PRIORITY_LANES.includes(n.lane)) out[id] = { lane: undefined }
  } else if ('lane' in patch && patch.lane !== n.lane) {
    // Done is the fifth lane: a finished project keeps the priority it had (as a done task does)
    const p = PRIORITIES.find((x) => x.name === patch.lane)
    if (p) out[id] = { priority: p.id }
    else if (n.priority && patch.lane !== DONE_LANE) out[id] = { priority: undefined }
  }
  return out
}
export const KIND_LABEL: Record<NodeKind, string> = { portfolio: 'Portfolio', project: 'Project', milestone: 'Milestone', task: 'Task' }
/** A task with tasks under it reads as a sub-milestone: it groups work, it is not a piece of work itself. */
export const isSubMilestone = (n: BoardNode, kids: ChildMap): boolean => n.kind === 'task' && (kids.get(n.id)?.length ?? 0) > 0
export const kindLabel = (n: BoardNode, kids: ChildMap): string => (isSubMilestone(n, kids) ? 'Sub-milestone' : KIND_LABEL[n.kind])
/** Short label of a priority for a chip ("Urgent", "Plan", …): the same list and colours as the board by priority. */
export const priorityChip = (p?: Priority): { name: string; color: string } | null => {
  const x = PRIORITIES.find((q) => q.id === p)
  return x ? { name: x.name.split(' · ')[0], color: x.color } : null
}
/**
 * Folded or not as the tree shows it. A sub-milestone nobody has unfolded yet starts folded (its count shows), so a
 * milestone reads as a short row of sub-milestones instead of every task at once. Unfolding stores collapsed: false.
 */
export const isFolded = (n: BoardNode, kids: ChildMap): boolean => n.collapsed ?? isSubMilestone(n, kids)
/** The board as the tree draws it: `collapsed` filled in with its default (see isFolded). Display only, never stored. */
export function withDefaultFolds(nodes: Record<string, BoardNode>): Record<string, BoardNode> {
  const kids = childMap(nodes)
  let out: Record<string, BoardNode> | null = null
  for (const n of Object.values(nodes)) if (n.collapsed === undefined && isSubMilestone(n, kids)) { out ??= { ...nodes }; out[n.id] = { ...n, collapsed: true } }
  return out ?? nodes
}
/** What a sub-milestone card says about the open work under it: the earliest planned finish, and how much is urgent. */
export function subMilestoneInfo(n: BoardNode, kids: ChildMap): { nextDue?: string; urgent: number } {
  let nextDue: string | undefined, urgent = 0
  const walk = (id: string): void => { for (const c of kids.get(id) ?? []) {
    if (kids.get(c.id)?.length) { walk(c.id); continue }
    if (c.status === 'done') continue
    if (c.end && (!nextDue || c.end < nextDue)) nextDue = c.end
    if (c.priority === 'urgent') urgent++
  } }
  walk(n.id)
  return { nextDue, urgent }
}

export const KIND_COLOR: Record<NodeKind, string> = { portfolio: '#C9A64B', project: '#D9925B', milestone: '#7FB3D5', task: '#8A93A6' }

/** What the + on a card creates. Tasks can nest (sub-tasks / work packages) to any depth. */
export const childKind = (k: NodeKind): NodeKind => (k === 'portfolio' ? 'project' : k === 'project' ? 'milestone' : 'task')

/** Why `n` cannot hang under `parent` (null = it can): kinds follow project > milestone > task > sub-task, and a
 *  card never goes into its own branch. */
export function reparentProblem(n: BoardNode, parent: BoardNode, nodes: Record<string, BoardNode>): string | null {
  if (n.kind === 'portfolio') return 'The portfolio cannot be moved'
  if (childKind(parent.kind) !== n.kind) return `A ${KIND_LABEL[n.kind].toLowerCase()} cannot go under a ${KIND_LABEL[parent.kind].toLowerCase()} (it takes a ${KIND_LABEL[childKind(parent.kind)].toLowerCase()})`
  for (let cur: BoardNode | undefined = parent, i = 0; cur && i < 80; cur = cur.parentId ? nodes[cur.parentId] : undefined, i++)
    if (cur.id === n.id) return 'A work item cannot be moved into its own branch'
  return null
}

/** One tap on a task's status pill. Blocked is set from the sheet, not the cycle. */
export const nextStatus = (s: Status): Status => (s === 'backlog' ? 'doing' : s === 'doing' ? 'done' : 'backlog')

export const todayYmd = (): string => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export type ChildMap = Map<string, BoardNode[]>
/** When a card sits on the timeline: its own planned/actual start, else the earliest date found under it. */
export function dateKey(n: BoardNode, kids: ChildMap, depth = 0): string | undefined {
  const own = n.start ?? n.end ?? n.actualStart ?? n.actualEnd
  if (own) return own
  if (depth > 20) return undefined
  const found = (kids.get(n.id) ?? []).map((c) => dateKey(c, kids, depth + 1)).filter(Boolean) as string[]
  return found.sort()[0]
}
/** Left = oldest, right = newest. Cards without any date are left to the other tie-breakers (position, then creation). */
export const byDate = (kids: ChildMap) => (a: BoardNode, b: BoardNode): number => {
  const da = dateKey(a, kids), db = dateKey(b, kids)
  return da && db && da !== db ? (da < db ? -1 : 1) : 0
}
export function childMap(nodes: Record<string, BoardNode>): ChildMap {
  const m: ChildMap = new Map()
  for (const n of Object.values(nodes)) if (n.parentId) m.set(n.parentId, [...(m.get(n.parentId) ?? []), n])
  for (const list of m.values()) list.sort((a, b) => a.createdAt - b.createdAt)
  return m
}

const LOOSE = '~'

function toRollup(nodes: Record<string, BoardNode>, kids: ChildMap): RPortfolio {
  const tasksUnder = (id: string, parentTask?: string): RTask[] =>
    (kids.get(id) ?? []).filter((n) => n.kind === 'task').flatMap((t) => [
      { id: t.id, status: t.status ?? 'backlog', weight: t.weight, after: t.after, start: t.start, end: t.end, parent: parentTask },
      ...tasksUnder(t.id, t.id),
    ])
  const projects = Object.values(nodes).filter((n) => n.kind === 'project')
  // Someone who was given a single milestone or task (card-level access) has it hanging straight off the
  // portfolio card, with no project in between. It still rolls up: as a project of its own.
  const loose = Object.values(nodes).filter((n) => (n.kind === 'milestone' || n.kind === 'task') && nodes[n.parentId ?? '']?.kind === 'portfolio')
  return {
    projects: [...projects.map((p) => ({
      id: p.id,
      milestones: (kids.get(p.id) ?? []).filter((m) => m.kind === 'milestone').map((m) => ({ id: m.id, tasks: tasksUnder(m.id) })),
    })), ...loose.map((n) => ({
      id: LOOSE + n.id,
      milestones: [n.kind === 'milestone' ? { id: n.id, tasks: tasksUnder(n.id) }
        : { id: LOOSE + n.id, tasks: [{ id: n.id, status: n.status ?? 'backlog', weight: n.weight, after: n.after, start: n.start, end: n.end }, ...tasksUnder(n.id, n.id)] }],
    }))],
  }
}

/** What a card shows. Everything here is derived; none of it is stored. */
export interface NodeView {
  pct: number
  done: number
  total: number
  color: string
  label: string
  /** a task with no sub-tasks: its status is set directly by the operator */
  leaf: boolean
}

export interface BoardView { r: RollupResult; kids: ChildMap; view: (n: BoardNode) => NodeView }

export function deriveBoard(nodes: Record<string, BoardNode>, asOf: string = todayYmd()): BoardView {
  const kids = childMap(nodes)
  const r = rollup(toRollup(nodes, kids), { asOf })
  const projectOf = (n: BoardNode): string | undefined => {
    let cur: BoardNode | undefined = n
    while (cur && cur.kind !== 'project') cur = cur.parentId ? nodes[cur.parentId] : undefined
    return cur?.id
  }
  const view = (n: BoardNode): NodeView => {
    if (n.kind === 'task') {
      const st: TaskState = r.taskState[n.id] ?? 'ready'
      const leaf = !(kids.get(n.id)?.length)
      return { pct: Math.round((r.credit[n.id] ?? 0) * 100), done: 0, total: 0, color: STATE_COLOR[st], label: STATE_LABEL[st], leaf }
    }
    const pg = n.kind === 'portfolio' ? r.portfolio
      : n.kind === 'project' ? r.projects[n.id]
      : (r.projects[projectOf(n) ?? ''] ?? r.projects[LOOSE + n.id])?.milestones[n.id]
    if (!pg) return { pct: 0, done: 0, total: 0, color: HEALTH_COLOR['on-track'], label: 'No tasks yet', leaf: false }
    return { pct: pg.pct, done: pg.done, total: pg.total, color: HEALTH_COLOR[pg.health], label: pg.total ? HEALTH_LABEL[pg.health] : 'No tasks yet', leaf: false }
  }
  return { r, kids, view }
}

const SLOT_W = 250, LEVEL_H = 170 // roomy on purpose: cards never crowd their neighbours' + and ▸ chips

/**
 * Where a new child's editor opens: one level below its parent, to the right of the right-most sibling, at every
 * level, so the board reads as a tree. It follows the user's own arrangement (siblings that were dragged elsewhere
 * pull the next one with them) and is only a suggestion; the card can be moved anywhere afterwards.
 */
export function nextChildSpot(parent: BoardNode, kids: ChildMap, wrap = COMPACT_MAX): { x: number; y: number } {
  const siblings = kids.get(parent.id) ?? []
  if (!siblings.length) return { x: parent.x, y: parent.y + LEVEL_H }
  // the next place in reading order: after the last card of the last row, or the start of a new row once that row
  // already holds COMPACT_MAX (a grid of projects gets its 17th card after the 16th, not at the end of the top row)
  const top = Math.min(...siblings.map((c) => c.y))
  const rowOf = (c: BoardNode): number => Math.round((c.y - top) / ROW_H)
  const lastRow = Math.max(...siblings.map(rowOf))
  const inLast = siblings.filter((c) => rowOf(c) === lastRow)
  const right = inLast.reduce((a, b) => (b.x > a.x ? b : a))
  if (lastRow === 0 && siblings.length < wrap) return { x: right.x + SLOT_W, y: right.y }
  if (inLast.length < wrap) return { x: right.x + SLOT_W, y: right.y }
  return { x: Math.min(...siblings.map((c) => c.x)), y: right.y + ROW_H }
}

/** Row pitch of a wrapped grid of cards (a card plus its fold badge and a gap). */
const ROW_H = 200

/** How many cards across still read comfortably on a screen this wide: 2 on a phone, up to 5 on a desktop. */
export const wrapFor = (screenW: number): number => Math.max(2, Math.min(COMPACT_MAX, Math.floor((screenW - 32) / (SLOT_W * 0.85))))

/**
 * Tidy: a clean top-down tree for one branch. Each level sits on its own row, children spread left to right in the
 * order they currently appear, parents centred above them. The branch's top card does not move.
 * A long row of cards with nothing showing under them (folded, or with no children) is wrapped into a grid `wrap`
 * cards across instead of one endless line: sixteen folded projects are four short rows, not a strip nobody can read.
 * Whatever sits under a folded card travels with it, so unfolding finds it right below.
 * Only ever run because the user asked for it; nothing calls this automatically.
 */
export function tidyPositions(root: BoardNode, kids: ChildMap, wrap = Infinity): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = {}
  let cursor = 0
  // a folded card is laid out as a single card
  const shown = (n: BoardNode): BoardNode[] => (n.collapsed && n.id !== root.id ? [] : kids.get(n.id) ?? [])
  const place = (n: BoardNode, y: number): number => {
    const all = shown(n)
    const grid = all.length > wrap && all.every((c) => !shown(c).length)
    // reading order when they will be (or already are) a grid, so tidying twice changes nothing; else left to right
    const top = Math.min(...all.map((c) => c.y))
    const rowOf = (c: BoardNode): number => (grid ? Math.round((c.y - top) / ROW_H) : 0)
    // when every card has a date the order is purely chronological (their old row no longer matters); otherwise the old reading order
    const dated = all.length > 0 && all.every((c) => dateKey(c, kids))
    const cs = [...all].sort((a, b) => (dated ? 0 : rowOf(a) - rowOf(b)) || byDate(kids)(a, b) || rowOf(a) - rowOf(b) || a.x - b.x || a.createdAt - b.createdAt)
    let x: number
    if (grid) {
      cs.forEach((c, i) => { out[c.id] = { x: cursor + (i % wrap) * SLOT_W, y: y + LEVEL_H + Math.floor(i / wrap) * ROW_H } })
      x = cursor + ((wrap - 1) * SLOT_W) / 2
      cursor += wrap * SLOT_W
    } else if (cs.length) { const xs = cs.map((c) => place(c, y + LEVEL_H)); x = (xs[0] + xs[xs.length - 1]) / 2 }
    else { x = cursor; cursor += SLOT_W }
    out[n.id] = { x, y }
    return x
  }
  place(root, 0)
  const dx = root.x - out[root.id].x, dy = root.y - out[root.id].y
  for (const id of Object.keys(out)) out[id] = { x: out[id].x + dx, y: out[id].y + dy }
  const carry = (n: BoardNode, mx: number, my: number): void => {
    for (const c of kids.get(n.id) ?? []) { out[c.id] = { x: c.x + mx, y: c.y + my }; carry(c, mx, my) }
  }
  const walk = (n: BoardNode): void => {
    if (n.collapsed && n.id !== root.id) carry(n, out[n.id].x - n.x, out[n.id].y - n.y)
    else for (const c of kids.get(n.id) ?? []) walk(c)
  }
  walk(root)
  return out
}

export const STICKY_COLORS = ['#E8C96A', '#B9CC4A', '#7FB3D5', '#E59A8C', '#F5EFE2']
export const SHAPE_FILLS = ['none', '#1B3159', '#F5EFE2', '#C9A64B', '#7FB3D5', '#92A524', '#C0392B', '#7B1FF5']
export const SHAPE_LINES = ['none', '#F5EFE2', '#C9A64B', '#7FB3D5', '#92A524', '#C0392B', '#16294E']
export const PEN_COLORS = ['#F5EFE2', '#C9A64B', '#C0392B', '#92A524', '#7FB3D5']

/** How far one open level pushes the cards below it. */
export const EXPAND_H = 175

/**
 * Where each card on the board is drawn. Nothing here is stored.
 * - The open card and its direct children sit where the user put them (their stored x/y).
 * - A child that is unfolded shows its branch laid out under it, spread a little so neighbouring chips never touch,
 *   and every card below its row moves down one EXPAND_H per open level to make room.
 * Folding is therefore just the flag: the layout returns to the stored one by construction, on every device,
 * whatever order things were opened in. Cards not covered here (none, normally) fall back to their stored spot.
 */
export function displayLayout(focus: BoardNode, kids: ChildMap, wrap = COMPACT_MAX): Record<string, { x: number; y: number }> {
  const out: Record<string, { x: number; y: number }> = { [focus.id]: { x: focus.x, y: focus.y } }
  const base = kids.get(focus.id) ?? []
  for (const c of base) out[c.id] = { x: c.x, y: c.y }
  const open = base.filter((c) => !c.collapsed && (kids.get(c.id)?.length ?? 0) > 0).sort((a, b) => a.y - b.y || a.x - b.x || a.createdAt - b.createdAt)
  // with something unfolded, the open card's children become one tidy row (each branch under its own card, never
  // interleaved with a neighbour's); folded back, every card returns to where it was placed
  // A task opened as its own board (a sub-milestone and its tasks) always reads as a tidy tree under it.
  if (open.length || (focus.kind === 'task' && base.length)) return { ...out, ...placeBranch(focus, { x: focus.x, y: focus.y }, kids, wrap).pos }
  for (const e of open) {
    const at = out[e.id]
    const br = placeBranch(e, at, kids, wrap)
    for (const id of Object.keys(out)) if (out[id].y > at.y + 100) out[id] = { x: out[id].x, y: out[id].y + br.depth }
    Object.assign(out, br.pos)
  }
  return out
}


export type LaneDir = 'rows' | 'cols'
export interface LaneBand { name: string; top: number; bottom: number; left: number; right: number; count: number }
export const UNSORTED = 'Unsorted'
export const LANE_MAX = 24
/** Every task under it is done (and there is at least one). Worked out, never stored, like progress. */
export function allTasksDone(id: string, kids: ChildMap): boolean {
  let leaves = 0, open = 0
  const walk = (pid: string): void => { for (const c of kids.get(pid) ?? []) { if (kids.get(c.id)?.length) walk(c.id); else if (c.kind === 'task') { leaves++; if (c.status !== 'done') open++ } } }
  walk(id)
  return leaves > 0 && open === 0
}
/**
 * The lane a card is shown in: its stored `lane`, except that a project whose tasks are all done sits in Done by
 * itself (and goes back to its own lane, i.e. its priority, when a task is reopened). Nothing is written.
 */
export const laneOf = (c: BoardNode, kids: ChildMap): string | undefined => (c.kind === 'project' && allTasksDone(c.id, kids) ? DONE_LANE : c.lane)
/** The lane names of a card's children, in order: the ones it lists, then any a child names, then Unsorted when some card has none. */
export function laneNames(focus: BoardNode, kids: ChildMap): string[] {
  const cs = kids.get(focus.id) ?? []
  const names = [...(focus.lanes ?? [])]
  for (const c of cs) { const l = laneOf(c, kids); if (l && l !== UNSORTED && !names.includes(l)) names.push(l) }
  if (cs.some((c) => { const l = laneOf(c, kids); return !l || !names.includes(l) })) names.push(UNSORTED)
  return names
}
const inLane = (c: BoardNode, name: string, names: string[], kids: ChildMap): boolean => { const l = laneOf(c, kids); return name === UNSORTED ? !l || !names.includes(l) : l === name }
export const LANE_COL_W = 280
/** A lane's row pitch and the tallest a card can get (three-line title + its chips), so long titles never poke out of the band. */
const LANE_GAP = 14, LANE_PAD = 12, LANE_CARD_MAX = 170
/** Rough height of a card with its chips when it has not been measured yet: 20px per title line (~21 characters), plus header, bar and chips. */
export const estimateCardH = (title: string): number => 106 + 20 * Math.min(4, Math.max(1, Math.ceil(title.length / 21)))
/**
 * Swimlane layout: the open card's children grouped by lane. 'rows' = one horizontal band per lane, each a left-to-right
 * grid (oldest first when dated); 'cols' = one vertical column per lane, each a top-to-bottom stack. An unfolded card
 * still opens its branch under it (in a column the branch stacks inside its own column), pushing the rest of its lane
 * down (rows: the lanes below too). Derived like displayLayout: the only thing stored is each card's `lane`.
 */
export function laneLayout(focus: BoardNode, kids: ChildMap, wrap = COMPACT_MAX, dir: LaneDir = 'rows', heights?: Record<string, number>): { pos: Record<string, { x: number; y: number }>; bands: LaneBand[] } {
  const cs = kids.get(focus.id) ?? []
  const names = laneNames(focus, kids)
  const out: Record<string, { x: number; y: number }> = { [focus.id]: { x: focus.x, y: focus.y } }
  const HEAD = 46
  const H = (c: BoardNode): number => heights?.[c.id] ?? estimateCardH(c.title)
  const order = (mine: BoardNode[]): BoardNode[] => {
    const dated = mine.length > 0 && mine.every((c) => dateKey(c, kids))
    return [...mine].sort((a, b) => (dated ? byDate(kids)(a, b) : 0) || a.y - b.y || a.x - b.x || a.createdAt - b.createdAt)
  }
  const open = (cards: BoardNode[]): BoardNode[] => cards.filter((c) => !c.collapsed && (kids.get(c.id)?.length ?? 0) > 0).sort((a, b) => out[a.id].y - out[b.id].y || out[a.id].x - out[b.id].x)

  if (dir === 'cols') {
    const left0 = focus.x - ((names.length - 1) / 2) * LANE_COL_W // card left edges: a column is centred on its cards (+95)
    const y0 = focus.y + LEVEL_H + 10
    const cols = names.map((name, k) => ({ name, x: left0 + k * LANE_COL_W, cards: order(cs.filter((c) => inLane(c, name, names, kids))) }))
    for (const col of cols) { let y = y0 + HEAD; for (const c of col.cards) { out[c.id] = { x: col.x, y }; y += H(c) + LANE_GAP } }
    for (const col of cols) {
      for (const e of open(col.cards)) {
        const at = out[e.id]
        const br = placeBranch(e, at, kids, 1)
        for (const id of Object.keys(out)) if (id !== e.id && Math.abs(out[id].x - col.x) < LANE_COL_W / 2 && out[id].y > at.y + 100) out[id] = { x: out[id].x, y: out[id].y + br.depth }
        Object.assign(out, br.pos)
      }
    }
    const hOf = (id: string): number => (heights?.[id] ?? LANE_CARD_MAX)
    const bottom = Math.max(y0 + HEAD + 60, ...Object.entries(out).map(([id, p]) => p.y + hOf(id))) + LANE_PAD
    return { pos: out, bands: cols.map((c) => ({ name: c.name, top: y0, bottom, left: c.x + 95 - LANE_COL_W / 2 + 12, right: c.x + 95 + LANE_COL_W / 2 - 12, count: c.cards.length })) }
  }

  // as wide as the fullest lane needs (never wider than the wrap), so deleting cards narrows the bands too
  const fullest = Math.max(1, ...names.map((n) => cs.filter((c) => inLane(c, n, names, kids)).length))
  const width = Math.min(wrap, fullest)
  const left0 = focus.x - ((width - 1) / 2) * BRANCH_W
  const lanes: { name: string; top: number; bottom: number; cards: BoardNode[] }[] = []
  const tidied = new Set<string>()
  let top = focus.y + LEVEL_H + 10
  for (const name of names) {
    const mine = order(cs.filter((c) => inLane(c, name, names, kids)))
    let y = top + HEAD
    if (mine.length && (focus.kind === 'task' || mine.some((c) => !c.collapsed && (kids.get(c.id)?.length ?? 0) > 0))) {
      // a lane with an unfolded card (or a task opened as its own board): one tidy row centred under the open card,
      // each branch in its own column under its card
      const t0 = tidyRow(mine, 0, y, kids, wrap)
      const lo = Math.min(...mine.map((c) => t0.pos[c.id].x)), hi = Math.max(...mine.map((c) => t0.pos[c.id].x + cardWidth(c)))
      const dx = Math.round(focus.x + cardWidth(focus) / 2 - (lo + hi) / 2)
      const t = { pos: Object.fromEntries(Object.entries(t0.pos).map(([id, p]) => [id, { x: p.x + dx, y: p.y }])), bottom: t0.bottom }
      Object.assign(out, t.pos); for (const c of mine) tidied.add(c.id)
      y = t.bottom + LANE_CARD_MAX + LANE_GAP
    } else for (let r = 0; r < mine.length; r += wrap) {
      const row = mine.slice(r, r + wrap)
      row.forEach((c, i) => { out[c.id] = { x: left0 + i * BRANCH_W, y } })
      y += Math.max(...row.map(H)) + LANE_GAP
    }
    // a band ends just below the chips of its tallest card (an empty lane keeps a small drop area)
    const bottom = (mine.length ? y - LANE_GAP : top + HEAD + 60) + LANE_PAD
    lanes.push({ name, top, bottom, cards: mine })
    top = bottom + 24
  }
  for (const e of open(cs)) {
    if (tidied.has(e.id)) continue
    const at = out[e.id]
    const br = placeBranch(e, at, kids, wrap)
    for (const id of Object.keys(out)) if (id !== e.id && out[id].y > at.y + 100) out[id] = { x: out[id].x, y: out[id].y + br.depth }
    for (const l of lanes) { if (l.top > at.y + 100) { l.top += br.depth; l.bottom += br.depth } else if (l.bottom > at.y) l.bottom += br.depth }
    Object.assign(out, br.pos)
  }
  const xs = Object.values(out).map((p) => p.x)
  const right = Math.max(left0 + (width - 1) * BRANCH_W, ...xs) + 190 + 36, left = Math.min(left0, ...xs) - 36 // an opened branch can be wider than the lane's grid
  return { pos: out, bands: lanes.map((l) => ({ name: l.name, top: l.top, bottom: l.bottom, left, right, count: l.cards.length })) }
}

/** Which lane a drop at (x, y) lands in: the band it is inside, else the nearest one. */
export function laneAt(bands: LaneBand[], dir: LaneDir, x: number, y: number): string | undefined {
  if (!bands.length) return undefined
  const key = dir === 'cols' ? x : y
  const lo = (b: LaneBand): number => (dir === 'cols' ? b.left : b.top), hi = (b: LaneBand): number => (dir === 'cols' ? b.right : b.bottom)
  const hit = bands.find((b) => key >= lo(b) && key <= hi(b))
  if (hit) return hit.name
  return [...bands].sort((a, b) => Math.abs(key - (lo(a) + hi(a)) / 2) - Math.abs(key - (lo(b) + hi(b)) / 2))[0].name
}

/** Lane edits as ONE store write each, so one undo puts a whole add / rename / remove / reorder back. */
export type LaneEdit = { type: 'add'; name: string } | { type: 'rename'; from: string; to: string } | { type: 'remove'; name: string } | { type: 'move'; name: string; by: -1 | 1 }
export function applyLaneEdit(nodes: Record<string, BoardNode>, focusId: string, kids: ChildMap, edit: LaneEdit): { nodes: Record<string, BoardNode>; error?: string } {
  const focus = nodes[focusId]
  if (!focus) return { nodes }
  const lanes = laneNames(focus, kids).filter((n) => n !== UNSORTED)
  const clean = (t: string): string => t.trim().replace(/\s+/g, ' ').slice(0, LANE_MAX)
  const taken = (n: string, except?: string): boolean => lanes.some((l) => l.toLowerCase() === n.toLowerCase() && l !== except) || n.toLowerCase() === UNSORTED.toLowerCase()
  const next = { ...nodes }
  const setLanes = (list: string[]): void => { next[focusId] = { ...focus, lanes: list, updatedAt: Date.now() } }
  if (edit.type === 'add') {
    const n = clean(edit.name)
    if (!n) return { nodes, error: 'Give the lane a name.' }
    if (taken(n)) return { nodes, error: `There is already a lane called "${n}".` }
    setLanes([...lanes, n])
  } else if (edit.type === 'rename') {
    const n = clean(edit.to)
    if (!n) return { nodes, error: 'Give the lane a name.' }
    if (n === edit.from) return { nodes }
    if (taken(n, edit.from)) return { nodes, error: `There is already a lane called "${n}".` }
    if (edit.from === UNSORTED) { // Unsorted is not a stored lane: naming it makes a real lane holding the cards that had none
      setLanes([...lanes, n])
      for (const c of kids.get(focusId) ?? []) if (!c.lane || !lanes.includes(c.lane)) next[c.id] = { ...c, lane: n, updatedAt: Date.now() }
      return { nodes: next }
    }
    setLanes(lanes.map((l) => (l === edit.from ? n : l)))
    for (const c of kids.get(focusId) ?? []) if (c.lane === edit.from) next[c.id] = { ...c, lane: n, updatedAt: Date.now() }
  } else if (edit.type === 'remove') {
    setLanes(lanes.filter((l) => l !== edit.name))
    for (const c of kids.get(focusId) ?? []) if (c.lane === edit.name) next[c.id] = { ...c, lane: undefined, updatedAt: Date.now() }
  } else {
    const i = lanes.indexOf(edit.name), j = i + edit.by
    if (i < 0 || j < 0 || j >= lanes.length) return { nodes }
    const l = [...lanes]; [l[i], l[j]] = [l[j], l[i]]
    setLanes(l)
  }
  return { nodes: next }
}

export const BRANCH_W = 250 // a little wider than a slot, so neighbouring + and ▸ chips never touch

/**
 * One unfolded card's branch, drawn the same way at every depth: its children in rows of at most COMPACT_MAX,
 * centred under it, and any of them that is unfolded too opens its own branch under it, pushing the rows below
 * down. `depth` is how far the cards under the parent's row must move to make room.
 */
/**
 * An unfolded card's branch, laid out as a tidy tree: its children in one row centred under it, each child given as
 * much width as its own open branch needs, so sibling branches sit side by side and never overlap or interleave
 * (an open sub-milestone's tasks hang directly under it, in its own column). Always one row (a wrapped grid made the
 * second row's lines cross the first's). Derived for display; nothing is stored.
 */
function placeBranch(e: BoardNode, at: { x: number; y: number }, kids: ChildMap, wrap: number): { pos: Record<string, { x: number; y: number }>; depth: number } {
  const pos: Record<string, { x: number; y: number }> = {}
  const order = (n: BoardNode): BoardNode[] => {
    // oldest on the left, newest on the right when every sibling has a date; otherwise the order the user placed them in
    const all = kids.get(n.id) ?? []
    const dated = all.length > 0 && all.every((c) => dateKey(c, kids))
    return [...all].sort((a, b) => (dated ? byDate(kids)(a, b) : 0) || a.y - b.y || a.x - b.x || a.title.localeCompare(b.title) || a.createdAt - b.createdAt)
  }
  const open = (n: BoardNode): boolean => !n.collapsed && (kids.get(n.id)?.length ?? 0) > 0
  // never a wrapped grid inside a branch: a second row puts its drops through the first row's (crossing lines)
  const grid = (_n: BoardNode): boolean => false
  const widthMemo = new Map<string, number>()
  const width = (n: BoardNode): number => {
    if (widthMemo.has(n.id)) return widthMemo.get(n.id)!
    const cs = order(n)
    const w = !open(n) ? BRANCH_W : grid(n) ? wrap * BRANCH_W : Math.max(BRANCH_W, cs.reduce((a, c) => a + width(c), 0))
    widthMemo.set(n.id, w)
    return w
  }
  let bottom = at.y
  // positions are left edges; children are centred on their parent's centre using each card's real width
  const place = (n: BoardNode, nAt: { x: number; y: number }): void => {
    const cs = order(n), y = nAt.y + LEVEL_H + 30
    if (grid(n)) {
      const cols = Math.min(cs.length, wrap)
      cs.forEach((c, i) => { pos[c.id] = { x: nAt.x + ((i % wrap) - (cols - 1) / 2) * BRANCH_W, y: y + Math.floor(i / wrap) * ROW_H }; bottom = Math.max(bottom, pos[c.id].y) })
      return
    }
    const total = cs.reduce((a, c) => a + width(c), 0)
    let left = nAt.x + cardWidth(n) / 2 - total / 2
    for (const c of cs) {
      const w = width(c)
      pos[c.id] = { x: Math.round(left + w / 2 - cardWidth(c) / 2), y }
      bottom = Math.max(bottom, y)
      left += w
      if (open(c)) place(c, pos[c.id])
    }
  }
  place(e, at)
  return { pos, depth: Object.keys(pos).length ? bottom - at.y - 5 : 0 }
}

/**
 * A row of sibling cards some of which are unfolded, as one tidy tree: the row's left edge at `left`, the cards at
 * `y`, each open card's branch directly under it in its own column. Returns every position and the lowest card's y.
 */
export function tidyRow(cards: BoardNode[], left: number, y: number, kids: ChildMap, wrap: number): { pos: Record<string, { x: number; y: number }>; bottom: number } {
  const ROW = '~row'
  const k2: ChildMap = new Map(kids); k2.set(ROW, cards)
  const fake = { id: ROW, kind: 'milestone', title: '', x: 0, y: y - LEVEL_H - 30, weight: 1, after: [], createdAt: 0, updatedAt: 0 } as BoardNode
  // the same `wrap`-wide grid the lane uses while everything is folded: opening a card must not reflow the lane
  const br = placeBranch(fake, { x: 0, y: fake.y }, k2, wrap)
  const minX = Math.min(...cards.map((c) => br.pos[c.id].x)), dx = left - minX
  const pos: Record<string, { x: number; y: number }> = {}
  let bottom = y
  for (const [id, p] of Object.entries(br.pos)) { pos[id] = { x: p.x + dx, y: p.y }; bottom = Math.max(bottom, p.y) }
  return { pos, bottom }
}

/** A card's drawn width (App.css: .wb-card 190px, .wb-card.wb-task 174px). Change them together. */
export const cardWidth = (n: Pick<BoardNode, 'kind'>): number => (n.kind === 'task' ? 174 : 190)

/** Cards in one row at most this many across; more wrap into a grid (Tidy, revealed branches, a card opened up). */
export const COMPACT_MAX = 5

/**
 * A card's children still in their first single long row (how they are added) are put into a COMPACT_MAX-wide grid
 * centred under it, each carrying what hangs under it. Anything the user has already arranged (not one row, or
 * few enough to fit) is left alone, so this runs once per card and never undoes a placement. null = nothing to do.
 */
export function compactChildren(focus: BoardNode, kids: ChildMap, wrap = COMPACT_MAX): Record<string, { x: number; y: number }> | null {
  const cs = kids.get(focus.id) ?? []
  if (cs.length <= wrap) return null
  const y0 = Math.min(...cs.map((c) => c.y))
  if (cs.some((c) => Math.abs(c.y - y0) > 12)) return null
  const sorted = [...cs].sort((a, b) => a.x - b.x || a.createdAt - b.createdAt)
  const left = focus.x - ((wrap - 1) * SLOT_W) / 2
  const out: Record<string, { x: number; y: number }> = {}
  const carry = (n: BoardNode, dx: number, dy: number): void => { for (const c of kids.get(n.id) ?? []) { out[c.id] = { x: c.x + dx, y: c.y + dy }; carry(c, dx, dy) } }
  sorted.forEach((c, i) => { const x = left + (i % wrap) * SLOT_W, y = y0 + Math.floor(i / wrap) * ROW_H; out[c.id] = { x, y }; carry(c, x - c.x, y - c.y) })
  return out
}
