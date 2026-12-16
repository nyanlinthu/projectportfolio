import { addPlan, addStarterKit, TEMPLATES } from '@/lib/pmkit'
import { diagramProblems, findLoops } from '@/lib/diagram'
import { childKind, deriveBoard, reparentProblem, KIND_LABEL, nextChildSpot, PRIORITIES, STATUSES } from '@/lib/board'
import { display } from '@/lib/formula'
import { linkPatch } from '@/lib/dates'
import { copyPayload, pastePayload } from '@/lib/clipboard'
import { redo, undo } from '@/lib/history'
import { buildIndex, searchIndex } from '@/lib/search'
import { topZ } from '@/lib/stack'
import { COLUMN_TYPES, computeTable, joinLinks, newRow, rowBody, splitLinks, tableOps } from '@/lib/table'
import { ROOT_ID, asAgent, takeCascade, useBoardStore } from '@/store/useBoardStore'
import { useElementStore } from '@/store/useElementStore'
import { useSession } from '@/store/useSession'
import { pageAnc, resolvePage } from '@/lib/scope'
import { sendMention } from '@/services/inbox'
import { BoardElement, BoardNode, ColumnType, DiagramEl, Priority, ShapeKind, Status } from '@/types'
import { estimateShape, LANE_PAD, POOL_HEAD_W, POOL_TITLE_H } from '@/lib/swimlane'
import { owningNodeId } from '@/lib/scope'

// The agent seam. Everything an AI agent may read or change on the board is a tool here, in the Anthropic
// tool-use shape (name, description, JSON-schema input). The tools call the same stores and the same derived
// logic (roll-up, formulas, search) the UI uses, so the agent sees exactly what a person sees and cannot
// write anything the UI could not have written.
//
// To use them in-app with a model: send TOOL_DEFS as `tools`, and run each tool_use block through callTool().
// agent/ serves this same list over MCP (Hermes, Claude Code, Codex, ...): it runs these functions server-side
// against a workspace loaded from Firestore. See agent/README.md.

export interface ToolDef {
  name: string
  description: string
  input_schema: { type: 'object'; properties: Record<string, unknown>; required?: string[] }
}
interface Tool extends ToolDef { run: (args: Record<string, unknown>) => unknown }

const str = (v: unknown, name: string): string => { if (typeof v !== 'string' || !v) throw new Error(`"${name}" is required`); return v }
const optStr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const nodes = (): Record<string, BoardNode> => useBoardStore.getState().nodes
const elements = (): BoardElement[] => useElementStore.getState().elements
const needNode = (id: unknown): BoardNode => { const n = nodes()[str(id, 'id')]; if (!n) throw new Error(`No work item with id ${String(id)}`); return n }
const needTable = (id: unknown): Extract<BoardElement, { kind: 'table' }> => {
  const e = elements().find((x) => x.id === id)
  if (!e || e.kind !== 'table') throw new Error(`No table with id ${String(id)}`)
  return e
}
// Not crypto.randomUUID: unavailable on plain-http LAN addresses (same reason as the stores).
const uid = (p: string): string => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
const SHAPES: ShapeKind[] = ['rect', 'round', 'diamond', 'ellipse', 'cylinder', 'pipe', 'chevron']
const STATUS_IDS = STATUSES.map((s) => s.id)
const PRIORITY_IDS = PRIORITIES.map((p) => p.id)

/** A work item as the agent sees it: stored fields plus what the roll-up derives. */
function describeNode(n: BoardNode, board = deriveBoard(nodes())): Record<string, unknown> {
  const v = board.view(n)
  return {
    id: n.id, kind: n.kind, title: n.title, parent_id: n.parentId ?? null,
    ...(n.kind === 'task' ? { status: n.status ?? 'backlog', priority: n.priority ?? null, state: v.label, assignee: n.assignee ?? null, start: n.start ?? null, end: n.end ?? null, actual_start: n.actualStart ?? null, actual_end: n.actualEnd ?? null, after: n.after ?? [] }
      : { progress_pct: v.pct, tasks_done: v.done, tasks_total: v.total, health: v.label }),
    children: (board.kids.get(n.id) ?? []).map((k) => k.id),
  }
}
function describeElement(e: BoardElement): Record<string, unknown> {
  const base = { id: e.id, kind: e.kind, on_board_of: e.scopeId, x: e.x, y: e.y, ...(e.dw ? { width: e.dw } : {}), ...(e.dh ? { height: e.dh } : {}) }
  if (e.kind === 'image') return { ...base, width: e.w, height: e.h } // pixels are never sent to the agent
  if (e.kind === 'stroke') return { ...base, note: 'freehand ink' }
  if (e.kind === 'table') {
    const computed = computeTable(e)
    return { ...base, title: e.title ?? '', ...(e.chart ? { chart: e.chart } : {}), columns: e.columns.map((c) => ({ name: c.name, type: c.type })),
      rows: e.rows.map((r, ri) => ({ row: ri + 1, row_id: r.id, values: Object.fromEntries(e.columns.map((c, ci) => [c.name || `col${ci + 1}`, c.type === 'link' ? linkTitles(r.cells[c.id]) : display(computed[ri][ci])])),
        formulas: Object.fromEntries(e.columns.filter((c) => (r.cells[c.id] ?? '').startsWith('=')).map((c) => [c.name, r.cells[c.id]])), page_text: rowBody(r), links: (r.links ?? []).map((l) => l.title) })) }
  }
  if (e.kind === 'pool') return { ...base, title: e.title ?? '', direction: e.dir === 'rows' ? 'horizontal lanes' : 'vertical lanes', lanes: e.lanes.map((l) => l.title), width: e.w, height: e.h }
  if (e.kind === 'page') return { ...base, title: e.title, text: e.body, links: (e.links ?? []).map((l) => l.title) }
  if (e.kind === 'link') return { ...base, links_to: e.key, title: e.title }
  if (e.kind === 'connector') return { ...base, from_id: e.fromId, to_id: e.toId, label: e.label ?? '' }
  if (e.kind === 'checklist') return { ...base, lists: e.groups.map((g) => ({ title: g.title, items: g.items.map((i) => ({ text: i.text, done: i.done })) })) }
  if (e.kind === 'kanban') return { ...base, title: e.title ?? '', cards: (e.cards ?? []).map((c) => ({ id: c.id, text: c.text, column: STATUSES[c.col]?.name, page_text: c.body ?? '' })) }
  if (e.kind === 'diagram') {
    const { effect, bones, vars, arrows, loopNames, stages, pipes } = e
    const found = e.type === 'loops' ? findLoops(vars ?? [], arrows ?? [], loopNames).loops.map((l) => ({ label: l.label, kind: l.kind === 'R' ? 'reinforcing' : 'balancing', name: l.name ?? '', key: l.key, chain: l.path.map((id) => vars?.find((v) => v.id === id)?.name) })) : undefined
    return { ...base, diagram_type: e.type, title: e.title, data: { effect, bones, vars, arrows, loopNames, stages, pipes }, ...(found ? { loops_found: found } : {}) }
  }
  return { ...base, text: e.text, ...(e.kind === 'shape' ? { shape: e.shape } : {}) }
}

/** A link cell as the agent reads it: what each key points at, by title. */
const linkTitles = (raw: string | undefined): { id: string; title: string }[] => splitLinks(raw).map((k) => {
  const n = nodes()[k]
  if (n) return { id: k, title: n.title }
  const pg = resolvePage(k, elements())
  const el = elements().find((e) => e.id === k)
  return { id: k, title: pg ? (pg.kind === 'page' ? pg.page.title : pg.kind === 'row' ? String(pg.row.cells[pg.table.columns[0]?.id] ?? 'Row') : pg.kind === 'card' ? pg.card.text : (pg.plan.kind === 'table' ? pg.plan.title ?? 'Plan' : 'Plan')) : el && 'title' in el ? String(el.title ?? el.kind) : el && 'text' in el ? String(el.text) : 'Deleted' }
})
const needCol = (t: { columns: { id: string; name: string }[] }, name: unknown): { id: string; name: string } => {
  const n = str(name, 'name').trim().toLowerCase(), c = t.columns.find((x) => x.name.trim().toLowerCase() === n)
  if (!c) throw new Error(`No column "${String(name)}". Columns: ${t.columns.map((x) => x.name).join(', ')}`)
  return c
}

const DIAGRAM_DATA = 'Diagram data by type. fishbone: {effect, bones:[{id,name,causes:[{id,text}]}]}. loops: {vars:[{id,name,x 0-1000,y 0-600,bad?}], arrows:[{id,from,to,sign:"+"|"-"}], loopNames:{<loop key>:name}}; loops and R/B are computed from arrows (get_item shows loops_found with keys). flow: {stages:[{id,name,sub?,tag?,x,y,z (3D; y up = progression, about -8..8),phase?,color?,note?,aspects:[{id,label,text,key? (search key of a plan/page/card)}]}], pipes:[{id,from,to,weight 0-1,phase?,color?}]}. Every list item needs a unique id.'
const diagramData = (v: unknown): Partial<DiagramEl> => {
  if (v === undefined) return {}
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error('"data" must be an object')
  const d = v as Record<string, unknown>
  const out: Partial<DiagramEl> = {}
  for (const k of ['effect', 'bones', 'vars', 'arrows', 'loopNames', 'stages', 'pipes'] as const) if (k in d) (out as Record<string, unknown>)[k] = d[k]
  return out
}

/** A clear spot for something new on a card's board: right of every card under it and every element already there. */
/**
 * A board to put things on: a work item (card id), or a page / expanded plan / table row (its page key, as
 * `get_item` and `search` show it). Pages and plans have their document at the top-left of their own board, so
 * new things go to the right of it.
 */
interface Board { id: string; x: number; y: number; doc: number }
const needBoard = (id: unknown): Board => {
  const key = str(id, 'on_board_of')
  const n = nodes()[key]
  if (n) return { id: n.id, x: n.x, y: n.y, doc: 0 }
  const pg = resolvePage(key, elements())
  if (!pg) throw new Error(`No work item, page or plan with id ${key}`)
  return { id: key, x: 0, y: 0, doc: pg.kind === 'plan' ? 1100 : 680 }
}

function clearSpot(n: Board | BoardNode): { x: number; y: number } {
  const kids = deriveBoard(nodes()).kids
  let right = n.x + Math.max(260, 'doc' in n ? n.doc : 0)
  const walk = (id: string): void => { for (const k of kids.get(id) ?? []) { right = Math.max(right, k.x + 260); walk(k.id) } }
  walk(n.id)
  for (const e of elements()) if (e.scopeId === n.id && e.kind !== 'connector') right = Math.max(right, e.x + ('w' in e && typeof e.w === 'number' ? e.w : 260))
  return { x: right + 80, y: n.y }
}

const TOOLS: Tool[] = [
  {
    name: 'get_schema',
    description: 'Explain what exists on the board and how the pieces relate. Call this first.',
    input_schema: { type: 'object', properties: {} },
    run: () => ({
      work_items: 'A tree: portfolio > project > milestone > task (tasks may have sub-tasks). Only tasks without sub-tasks carry a status. Progress and health of everything above are derived from task status and are never set directly.',
      task_statuses: STATUS_IDS,
      task_priorities: 'Eisenhower disposition of a task, or null when not sorted yet: ' + PRIORITIES.map((p) => `${p.id} (${p.hint.toLowerCase()})`).join(', ') + '. Independent of status; a done task keeps its priority.',
      board_elements: 'Free-form things placed on a work item\'s board: page (title + text + @links), pool (a swimlane board: lanes for process flows by department / team; other items sit on top of it), text, sticky, shape, checklist, kanban (its own cards, independent of tasks), table (typed properties; each row is a page; text/number cells may be "=formulas" with A1 references and can read their card via PROGRESS(), TASKS(), DONE(), CARD()), connector (an arrow between any two items), image, stroke, diagram (fishbone / causal loops / 3D flow map drawn from its own data; add_diagram).',
      dependencies: 'A task\'s `after` lists the tasks that must finish before it starts (link_dependency). A task waiting on an unfinished one is "waiting"; started before them, "out-of-sequence".',
      ids: 'Every work item and element has an id. The portfolio id is "' + ROOT_ID + '".',
    }),
  },
  {
    name: 'get_outline',
    description: 'The whole work breakdown as a tree with ids, task status, assignees and rolled-up progress. Optionally start from one work item.',
    input_schema: { type: 'object', properties: { root_id: { type: 'string', description: 'Start from this work item instead of the portfolio.' } } },
    run: (a) => {
      const all = nodes(), board = deriveBoard(all)
      const walk = (n: BoardNode): Record<string, unknown> => ({ ...describeNode(n, board), children: (board.kids.get(n.id) ?? []).map(walk) })
      return walk(optStr(a.root_id) ? needNode(a.root_id) : all[ROOT_ID])
    },
  },
  {
    name: 'search',
    description: 'Full-text search across everything: work items, notes, shapes, checklist items, kanban cards, table rows, arrow labels. Same index as the search bar.',
    input_schema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number' } }, required: ['query'] },
    run: (a) => searchIndex(buildIndex(nodes(), elements()), str(a.query, 'query'), typeof a.limit === 'number' ? a.limit : 20)
      .map((h) => ({ kind: h.kind, title: h.title, where: h.context, id: h.nodeId ?? h.elementId, row_id: h.rowId })),
  },
  {
    name: 'get_item',
    description: 'Full detail of one work item or one board element by id. For a work item, also lists the elements on its board.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    run: (a) => {
      const id = str(a.id, 'id')
      const n = nodes()[id]
      if (n) return { ...describeNode(n), on_its_board: elements().filter((e) => e.scopeId === id).map(describeElement) }
      const e = elements().find((x) => x.id === id)
      if (e) return describeElement(e)
      throw new Error(`Nothing with id ${id}`)
    },
  },
  {
    name: 'add_work_item',
    description: 'Add a work item under a parent. The kind follows from the parent: a project under the portfolio, a milestone under a project, a task under a milestone, a sub-task under a task.',
    input_schema: { type: 'object', properties: { parent_id: { type: 'string' }, title: { type: 'string' }, assignee: { type: 'string' } }, required: ['parent_id', 'title'] },
    run: (a) => {
      const parent = needNode(a.parent_id)
      const spot = nextChildSpot(parent, deriveBoard(nodes()).kids)
      const store = useBoardStore.getState()
      const id = store.addNode(childKind(parent.kind), parent.id, spot.x, spot.y, str(a.title, 'title'))
      store.setZ({ [id]: topZ() })
      if (optStr(a.assignee)) store.updateNode(id, { assignee: optStr(a.assignee) })
      return describeNode(nodes()[id])
    },
  },
  {
    name: 'update_work_item',
    description: 'Change a work item: title, for tasks the status, for tasks and projects the priority (empty string clears it; a project priority is also its swimlane on the parent board), the assignee and planned dates (YYYY-MM-DD). Progress cannot be set; it follows from task status. Changing planned dates moves the tasks that wait on it (keeping their gap) and, for a milestone/sub-milestone, the dated tasks under it; done tasks never move. The answer lists them in also_moved.',
    input_schema: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, status: { type: 'string', enum: STATUS_IDS }, priority: { type: 'string', enum: [...PRIORITY_IDS, ''] }, assignee: { type: 'string' }, start: { type: 'string', description: 'planned start YYYY-MM-DD (any kind)' }, end: { type: 'string', description: 'planned finish' }, actual_start: { type: 'string', description: 'tasks: when work really started' }, actual_end: { type: 'string', description: 'tasks: when it really finished' } }, required: ['id'] },
    run: (a) => {
      const n = needNode(a.id)
      const patch: Partial<BoardNode> = {}
      if (optStr(a.title)) patch.title = optStr(a.title)
      if (a.status !== undefined) {
        if (n.kind !== 'task') throw new Error(`${KIND_LABEL[n.kind]} status is derived from its tasks and cannot be set`)
        if (!STATUS_IDS.includes(a.status as Status)) throw new Error(`status must be one of ${STATUS_IDS.join(', ')}`)
        patch.status = a.status as Status
      }
      if (a.priority !== undefined) {
        if (n.kind !== 'task' && n.kind !== 'project') throw new Error('Only tasks and projects have a priority')
        if (a.priority !== '' && !PRIORITY_IDS.includes(a.priority as Priority)) throw new Error(`priority must be one of ${PRIORITY_IDS.join(', ')} or empty`)
        patch.priority = (a.priority as Priority) || undefined
      }
      for (const k of ['assignee', 'start', 'end'] as const) if (typeof a[k] === 'string') patch[k] = (a[k] as string) || undefined
      if (typeof a.actual_start === 'string') patch.actualStart = (a.actual_start as string) || undefined
      if (typeof a.actual_end === 'string') patch.actualEnd = (a.actual_end as string) || undefined
      takeCascade()
      useBoardStore.getState().updateNode(n.id, patch)
      const moved = takeCascade()
      // moving dates moves what waits on it / hangs under it (lib/schedule.ts); say what else moved
      return { ...describeNode(nodes()[n.id]), ...(moved ? { also_moved: moved.ids.map((id) => ({ id, title: nodes()[id].title, start: nodes()[id].start, end: nodes()[id].end })) } : {}) }
    },
  },
  {
    name: 'delete_work_item',
    description: 'Delete a work item and everything under it. Cannot be undone. The portfolio itself cannot be deleted.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    run: (a) => { const n = needNode(a.id); if (n.id === ROOT_ID) throw new Error('The portfolio cannot be deleted'); useBoardStore.getState().deleteNode(n.id); return { deleted: n.id } },
  },
  {
    name: 'add_note',
    description: 'Put a text label or a sticky note on a board: a work item\'s, or a page\'s / expanded plan\'s (its page key).',
    input_schema: { type: 'object', properties: { on_board_of: { type: 'string', description: 'Work item id, or a page key: a page or plan element id, or tableId:rowId.' }, text: { type: 'string' }, kind: { type: 'string', enum: ['text', 'sticky'] } }, required: ['on_board_of', 'text'] },
    run: (a) => {
      const n = needBoard(a.on_board_of)
      const mine = elements().filter((e) => e.scopeId === n.id && (e.kind === 'text' || e.kind === 'sticky')).length
      const at = { scopeId: n.id, z: topZ(), x: n.x + Math.max(230, n.doc + 80), y: n.y + mine * 140, text: str(a.text, 'text') }
      const id = a.kind === 'text' ? useElementStore.getState().add({ ...at, kind: 'text' }) : useElementStore.getState().add({ ...at, kind: 'sticky', color: '#E8C96A' })
      return { id }
    },
  },
  {
    name: 'add_page',
    description: 'Create a standalone page (title + text) on a board: a work item\'s, or a page\'s / expanded plan\'s (its page key).',
    input_schema: { type: 'object', properties: { on_board_of: { type: 'string' }, title: { type: 'string' }, text: { type: 'string' } }, required: ['on_board_of', 'title'] },
    run: (a) => {
      const n = needBoard(a.on_board_of)
      return { id: useElementStore.getState().add({ kind: 'page', scopeId: n.id, z: topZ(), x: n.x + Math.max(230, n.doc + 80), y: n.doc ? n.y : n.y - 120, title: str(a.title, 'title'), body: optStr(a.text) ?? '' }) }
    },
  },
  {
    name: 'add_diagram',
    description: `Put a diagram on a board (a work item id, or a page / plan key — a plan's element id opens as its own board): "fishbone" (causes of one effect), "loops" (causal loop diagram; reinforcing/balancing loops are found automatically) or "flow" (a 3D flow map of stages and pipes, pipe width = volume, each stage with aspects linking to plans/pages). ${DIAGRAM_DATA}`,
    input_schema: { type: 'object', properties: { on_board_of: { type: 'string' }, type: { type: 'string', enum: ['fishbone', 'loops', 'flow'] }, title: { type: 'string' }, data: { type: 'object' },
      x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } }, required: ['on_board_of', 'type', 'title'] },
    run: (a) => {
      const n = needBoard(a.on_board_of), type = str(a.type, 'type') as DiagramEl['type']
      const data = diagramData(a.data), bad = diagramProblems({ type, ...data })
      if (bad.length) throw new Error(`Diagram data: ${bad.join('; ')}`)
      const at = typeof a.x === 'number' && typeof a.y === 'number' ? { x: a.x, y: a.y } : clearSpot(n)
      const size = { dw: typeof a.width === 'number' ? a.width : 520, dh: typeof a.height === 'number' ? a.height : 380 }
      return { id: useElementStore.getState().add({ kind: 'diagram', scopeId: n.id, z: topZ(), ...at, ...size, type, title: str(a.title, 'title'), ...data } as Omit<DiagramEl, 'id'>) }
    },
  },
  {
    name: 'update_diagram',
    description: `Change a diagram: its title, and/or replace any of its data lists (only the keys you pass change). ${DIAGRAM_DATA}`,
    input_schema: { type: 'object', properties: { id: { type: 'string' }, title: { type: 'string' }, data: { type: 'object' } }, required: ['id'] },
    run: (a) => {
      const e = elements().find((x) => x.id === a.id)
      if (!e || e.kind !== 'diagram') throw new Error(`No diagram with id ${String(a.id)}`)
      const data = diagramData(a.data), bad = diagramProblems({ ...e, ...data })
      if (bad.length) throw new Error(`Diagram data: ${bad.join('; ')}`)
      useElementStore.getState().update(e.id, { ...data, ...(optStr(a.title) !== undefined ? { title: optStr(a.title) } : {}) })
      return { ok: true }
    },
  },
  {
    name: 'mention_teammate',
    description: 'Notify a teammate about a page (a page element id, or tableId:rowId for a table row): adds "@Name" to the page text and puts a notification in their bell that opens this page. Use list_teammates for ids. Only teammates who can see the page can be mentioned.',
    input_schema: { type: 'object', properties: { page_key: { type: 'string' }, uid: { type: 'string' } }, required: ['page_key', 'uid'] },
    run: (a) => {
      const key = str(a.page_key, 'page_key'), uid = str(a.uid, 'uid')
      const m = useSession.getState().members.find((x) => x.uid === uid)
      if (!m) throw new Error(`No teammate with uid "${uid}" in this workspace`)
      const anc = pageAnc(key, nodes(), elements())
      if (m.scopes?.length && !anc.some((id) => m.scopes!.includes(id))) throw new Error(`${m.name} cannot see that page`)
      const [eid, rid] = key.split(':')
      const el = elements().find((e) => e.id === eid)
      const link = { key: `person:${uid}`, title: m.name }
      let title = ''
      if (el?.kind === 'page' && !rid) {
        title = el.title
        useElementStore.getState().update(el.id, { body: `${el.body}${el.body ? ' ' : ''}@${m.name} `, links: [...(el.links ?? []).filter((l) => l.key !== link.key), link] })
      } else if (el?.kind === 'table' && rid) {
        const row = el.rows.find((r) => r.id === rid)
        if (!row) throw new Error(`No row "${rid}" in table ${eid}`)
        title = `${el.title || 'Table'} row`
        tableOps.patchRow(el.id, rid, { body: `${rowBody(row)}${rowBody(row) ? ' ' : ''}@${m.name} `, links: [...(row.links ?? []).filter((l) => l.key !== link.key), link] })
      } else throw new Error(`No page "${key}"`)
      void sendMention(uid, key, title, anc)
      return { notified: m.name }
    },
  },
  {
    name: 'list_teammates',
    description: 'The people in this workspace: uid, name, email, role, and the cards they are limited to (empty = everything).',
    input_schema: { type: 'object', properties: {} },
    run: () => useSession.getState().members.map((m) => ({ uid: m.uid, name: m.name, email: m.email, role: m.role, scopes: m.scopes ?? [] })),
  },
  {
    name: 'add_plan',
    description: `Add a project plan (PMBOK knowledge-area document) to a project; it appears in that project's Plans sheet. Templates: ${TEMPLATES.map((t) => `${t.id} (${t.title}, ${t.area})`).join('; ')}. Use "starter" for the starter set every new project gets.`,
    input_schema: { type: 'object', properties: { project_id: { type: 'string' }, template: { type: 'string' } }, required: ['project_id', 'template'] },
    run: (a) => {
      const n = needNode(a.project_id)
      const t = str(a.template, 'template')
      if (t === 'starter') { addStarterKit(n.id); return { ok: true } }
      const id = addPlan(n.id, t)
      if (!id) throw new Error(`No plan template "${t}"`)
      return { id }
    },
  },
  {
    name: 'connect',
    description: 'Draw an arrow from one item to another (work items or board elements), with an optional label.',
    input_schema: { type: 'object', properties: { from_id: { type: 'string' }, to_id: { type: 'string' }, label: { type: 'string' } }, required: ['from_id', 'to_id'] },
    run: (a) => {
      const from = str(a.from_id, 'from_id'), to = str(a.to_id, 'to_id')
      const exists = (id: string): string | undefined => (nodes()[id] ? id : elements().find((e) => e.id === id)?.scopeId)
      const scope = exists(from)
      if (!scope || !exists(to)) throw new Error('Both ends must be existing items')
      return { id: useElementStore.getState().add({ kind: 'connector', scopeId: nodes()[scope]?.parentId ?? scope, x: 0, y: 0, fromId: from, toId: to, label: optStr(a.label) }) }
    },
  },
  {
    name: 'table_set_cell',
    description: 'Write one table cell. Row is 1-based; column is its name or its letter (A, B, …). A value starting with "=" is a formula. A link column takes one or more work item ids / page keys, comma-separated. Returns the computed result.',
    input_schema: { type: 'object', properties: { table_id: { type: 'string' }, row: { type: 'number' }, column: { type: 'string' }, value: { type: 'string' } }, required: ['table_id', 'row', 'column', 'value'] },
    run: (a) => {
      const t = needTable(a.table_id)
      const col = str(a.column, 'column')
      const ci = t.columns.findIndex((c, i) => c.name.toLowerCase() === col.toLowerCase() || String.fromCharCode(65 + i) === col.toUpperCase())
      const ri = Number(a.row) - 1
      if (ci < 0) throw new Error(`No column "${col}"`)
      if (!(ri >= 0 && ri < t.rows.length)) throw new Error(`Row ${String(a.row)} does not exist (table has ${t.rows.length})`)
      // a link cell takes one or more ids / page keys, separated by commas or spaces
      const v = t.columns[ci].type === 'link' ? joinLinks(splitLinks(String(a.value ?? ''))) : String(a.value ?? '')
      const rows = t.rows.map((r, i) => (i === ri ? { ...r, cells: { ...r.cells, [t.columns[ci].id]: v } } : r))
      useElementStore.getState().update(t.id, { rows })
      return { result: display(computeTable({ ...t, rows })[ri][ci]) }
    },
  },
  {
    name: 'table_add_row',
    description: 'Append a row to a table. `values` maps column names to values (formulas allowed).',
    input_schema: { type: 'object', properties: { table_id: { type: 'string' }, values: { type: 'object' } }, required: ['table_id'] },
    run: (a) => {
      const t = needTable(a.table_id)
      const row = newRow()
      for (const [k, v] of Object.entries((a.values as Record<string, unknown>) ?? {})) {
        const c = t.columns.find((x) => x.name.toLowerCase() === k.toLowerCase())
        if (!c) throw new Error(`No column "${k}"`)
        row.cells[c.id] = c.type === 'link' ? joinLinks(splitLinks(String(v))) : String(v)
      }
      useElementStore.getState().update(t.id, { rows: [...t.rows, row] })
      return { row: t.rows.length + 1, row_id: row.id }
    },
  },
  {
    name: 'add_column',
    description: `Add a column (property) to a table. Types: ${COLUMN_TYPES.map((c) => c.id).join(', ')}. \`options\` are the choices of a select / multiselect / status column. \`after\` = the name of the column it goes after (default: last). A risk register (title with "Risk") with a link column "Mitigation task" or "Affects" puts its open risks on the linked tasks. Cannot be undone.`,
    input_schema: { type: 'object', properties: { table_id: { type: 'string' }, name: { type: 'string' }, type: { type: 'string', enum: COLUMN_TYPES.map((c) => c.id) }, options: { type: 'array', items: { type: 'string' } }, after: { type: 'string' } }, required: ['table_id', 'name', 'type'] },
    run: (a) => {
      const t = needTable(a.table_id), name = str(a.name, 'name').trim(), type = str(a.type, 'type') as ColumnType
      if (!COLUMN_TYPES.some((c) => c.id === type)) throw new Error(`type must be one of ${COLUMN_TYPES.map((c) => c.id).join(', ')}`)
      if (t.columns.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) throw new Error(`The table already has a column "${name}"`)
      const after = a.after !== undefined ? t.columns.findIndex((c) => c.id === needCol(t, a.after).id) : undefined
      const id = tableOps.insertColumn(t.id, name, type, Array.isArray(a.options) ? a.options.map(String) : undefined, after)
      return { column_id: id, columns: needTable(t.id).columns.map((c) => c.name) }
    },
  },
  {
    name: 'rename_column',
    description: 'Rename a table column. Its values stay. Cannot be undone.',
    input_schema: { type: 'object', properties: { table_id: { type: 'string' }, name: { type: 'string' }, new_name: { type: 'string' } }, required: ['table_id', 'name', 'new_name'] },
    run: (a) => {
      const t = needTable(a.table_id), c = needCol(t, a.name), to = str(a.new_name, 'new_name').trim()
      if (t.columns.some((x) => x.id !== c.id && x.name.trim().toLowerCase() === to.toLowerCase())) throw new Error(`The table already has a column "${to}"`)
      tableOps.patchColumn(t.id, c.id, { name: to })
      return { columns: needTable(t.id).columns.map((x) => x.name) }
    },
  },
  {
    name: 'remove_column',
    description: 'Remove a table column. The last column cannot be removed. Cannot be undone.',
    input_schema: { type: 'object', properties: { table_id: { type: 'string' }, name: { type: 'string' } }, required: ['table_id', 'name'] },
    run: (a) => {
      const t = needTable(a.table_id), c = needCol(t, a.name)
      if (t.columns.length < 2) throw new Error('A table keeps at least one column')
      tableOps.removeColumn(t.id, c.id)
      return { removed: c.name, columns: needTable(t.id).columns.map((x) => x.name) }
    },
  },
  {
    name: 'add_checklist',
    description: 'Put a checklist (a titled tick list) on a board: a work item\'s, or a page\'s / expanded plan\'s (its page key).',
    input_schema: { type: 'object', properties: { on_board_of: { type: 'string', description: 'Work item id, or a page key: a page or plan element id, or tableId:rowId.' }, title: { type: 'string' }, items: { type: 'array', items: { type: 'string' } } }, required: ['on_board_of'] },
    run: (a) => {
      const n = needBoard(a.on_board_of)
      const items = (Array.isArray(a.items) ? a.items : []).map((t) => ({ id: uid('i'), text: String(t), done: false }))
      const at = clearSpot(n)
      return { id: useElementStore.getState().add({ kind: 'checklist', scopeId: n.id, z: topZ(), x: at.x, y: at.y, groups: [{ id: uid('g'), title: optStr(a.title) ?? '', items }] }) }
    },
  },
  {
    name: 'update_checklist',
    description: 'Change a checklist: add items, tick or untick items, remove items, rename the list. Items are referred to by their 1-based number or their text. `list` picks the list inside the checklist (1-based, default 1).',
    input_schema: { type: 'object', properties: { id: { type: 'string' }, list: { type: 'number' }, title: { type: 'string' }, add: { type: 'array', items: { type: 'string' } }, tick: { type: 'array', items: { type: ['string', 'number'] } }, untick: { type: 'array', items: { type: ['string', 'number'] } }, remove: { type: 'array', items: { type: ['string', 'number'] } } }, required: ['id'] },
    run: (a) => {
      const e = elements().find((x) => x.id === a.id)
      if (!e || e.kind !== 'checklist') throw new Error(`No checklist with id ${String(a.id)}`)
      const gi = (typeof a.list === 'number' ? a.list : 1) - 1
      if (!e.groups[gi]) throw new Error(`The checklist has ${e.groups.length} list(s)`)
      const g = { ...e.groups[gi], items: [...e.groups[gi].items] }
      const find = (ref: unknown): number => {
        const i = typeof ref === 'number' ? ref - 1 : g.items.findIndex((it) => it.text.trim().toLowerCase() === String(ref).trim().toLowerCase())
        if (!(i >= 0 && i < g.items.length)) throw new Error(`No item "${String(ref)}" in that list`)
        return i
      }
      const list = (k: string): unknown[] => (Array.isArray(a[k]) ? (a[k] as unknown[]) : [])
      for (const r of list('tick')) { const i = find(r); g.items[i] = { ...g.items[i], done: true } }
      for (const r of list('untick')) { const i = find(r); g.items[i] = { ...g.items[i], done: false } }
      const drop = new Set(list('remove').map(find))
      g.items = g.items.filter((_, i) => !drop.has(i))
      for (const t of list('add')) g.items.push({ id: uid('i'), text: String(t), done: false })
      if (typeof a.title === 'string') g.title = a.title
      useElementStore.getState().update(e.id, { groups: e.groups.map((x, i) => (i === gi ? g : x)) })
      return { items: g.items.map((it, i) => ({ n: i + 1, text: it.text, done: it.done })) }
    },
  },
  {
    name: 'update_element',
    description: 'Edit a board element\'s words: a page\'s title and text (e.g. fill in a project charter), a note\'s or shape\'s text, a table/kanban/swimlane title, an arrow\'s label, swimlane lane names. `append` adds to the end of a page\'s text or a note instead of replacing it. `x`/`y` move it on the board.',
    input_schema: { type: 'object', properties: { id: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, title: { type: 'string' }, text: { type: 'string', description: 'page text, or the text of a note/sticky/shape' }, append: { type: 'string' }, label: { type: 'string' }, lanes: { type: 'array', items: { type: 'string' } } }, required: ['id'] },
    run: (a) => {
      const e = elements().find((x) => x.id === a.id)
      if (!e) throw new Error(`No element with id ${String(a.id)}`)
      const patch: Record<string, unknown> = {}
      const s = (k: string): string | undefined => (typeof a[k] === 'string' ? (a[k] as string) : undefined)
      if (typeof a.x === 'number' && Number.isFinite(a.x)) patch.x = Math.round(a.x)
      if (typeof a.y === 'number' && Number.isFinite(a.y)) patch.y = Math.round(a.y)
      if (e.kind === 'diagram' && s('title') !== undefined) patch.title = s('title')
      if (e.kind === 'page') {
        if (s('title') !== undefined) patch.title = s('title')
        if (s('text') !== undefined) patch.body = s('text')
        if (s('append')) patch.body = `${e.body}${e.body ? '\n' : ''}${s('append')}`
      } else if (e.kind === 'text' || e.kind === 'sticky' || e.kind === 'shape') {
        if (s('text') !== undefined) patch.text = s('text')
        if (s('append')) patch.text = `${e.text}${e.text ? '\n' : ''}${s('append')}`
      } else if ((e.kind === 'table' || e.kind === 'kanban' || e.kind === 'pool') && s('title') !== undefined) patch.title = s('title')
      else if (e.kind === 'connector' && s('label') !== undefined) patch.label = s('label')
      if (e.kind === 'pool' && Array.isArray(a.lanes)) {
        const names = (a.lanes as unknown[]).map(String)
        patch.lanes = names.map((t, i) => ({ ...(e.lanes[i] ?? { id: uid('l') }), title: t }))
      }
      if (!Object.keys(patch).length) throw new Error(`Nothing to change on a ${e.kind} with those fields`)
      useElementStore.getState().update(e.id, patch as never)
      return describeElement(elements().find((x) => x.id === e.id)!)
    },
  },
  {
    name: 'add_workflow',
    description: 'Draw a process flow as a swimlane board on a work item\'s board: one lane per team/role, steps placed in their lane in order and joined by arrows. Shapes: rect (process step, default), round (start/end), diamond (decision), ellipse (connector point), cylinder (database/storage), pipe (pipe segment), chevron (pipeline stage).',
    input_schema: { type: 'object', properties: {
      on_board_of: { type: 'string' }, title: { type: 'string' }, lanes: { type: 'array', items: { type: 'string' } },
      steps: { type: 'array', items: { type: 'object', properties: { lane: { type: 'string' }, text: { type: 'string' }, shape: { type: 'string', enum: ['rect', 'round', 'diamond', 'ellipse', 'cylinder', 'pipe', 'chevron'] } }, required: ['lane', 'text'] } },
      connect: { type: 'boolean', description: 'Join consecutive steps with arrows (default true).' },
    }, required: ['on_board_of', 'lanes', 'steps'] },
    run: (a) => {
      const n = needBoard(a.on_board_of)
      const lanes = (Array.isArray(a.lanes) ? a.lanes : []).map(String)
      const steps = (Array.isArray(a.steps) ? a.steps : []) as { lane: string; text: string; shape?: string }[]
      if (!lanes.length) throw new Error('Give at least one lane')
      const laneOf = (name: string): number => { const i = lanes.findIndex((l) => l.toLowerCase() === String(name).toLowerCase()); if (i < 0) throw new Error(`Step lane "${name}" is not one of the lanes`); return i }
      steps.forEach((st) => laneOf(st.lane))
      // Each lane is as tall as its tallest step (sized from the text, the way the app will draw it) plus padding;
      // the board is as wide as the steps. The app keeps it that way as text changes (lib/swimlane.ts, both sides).
      const shapeOf = (st: { shape?: string }): ShapeKind => (SHAPES.includes(String(st.shape) as ShapeKind) ? st.shape : 'rect') as ShapeKind
      const sizes = steps.map((st) => estimateShape(shapeOf(st), String(st.text)))
      const laneH = lanes.map((_, li) => Math.max(160, ...steps.map((st, i) => (laneOf(st.lane) === li ? sizes[i].h + 2 * LANE_PAD : 0))))
      const laneTop = laneH.map((_, i) => POOL_TITLE_H + laneH.slice(0, i).reduce((a, b) => a + b, 0))
      const STEP_W = Math.max(200, ...sizes.map((z) => z.w + 50)), { x: x0, y: y0 } = clearSpot(n)
      const left = POOL_HEAD_W + LANE_PAD + 10
      const w = Math.max(760, left + (steps.length ? (steps.length - 1) * STEP_W + Math.max(...sizes.map((z) => z.w)) : 0) + LANE_PAD + 20)
      const h = POOL_TITLE_H + laneH.reduce((a, b) => a + b, 0)
      const store = useElementStore.getState()
      const pool = store.add({ kind: 'pool', scopeId: n.id, z: 0, x: x0, y: y0, dir: 'rows', w, h, title: optStr(a.title) ?? '', lanes: lanes.map((t, i) => ({ id: uid('l'), title: t, size: laneH[i] })) })
      const ids = steps.map((st, i) => { const li = laneOf(st.lane); return store.add({ kind: 'shape', scopeId: n.id, z: topZ(), shape: shapeOf(st), text: String(st.text),
        x: x0 + left + i * STEP_W + Math.round((Math.max(...sizes.map((z) => z.w)) - sizes[i].w) / 2), y: y0 + laneTop[li] + Math.round((laneH[li] - sizes[i].h) / 2) }) })
      // process-flow arrows are 90° elbows (draw.io's default), between the facing side midpoints
      const arrows = a.connect === false ? [] : ids.slice(1).map((to, i) => store.add({ kind: 'connector', scopeId: n.id, x: 0, y: 0, fromId: ids[i], toId: to, route: 'orthogonal' }))
      return { pool_id: pool, step_ids: ids, arrow_ids: arrows }
    },
  },
  {
    name: 'move_work_item',
    description: 'Move a work item (with everything under it) to another parent: a task to another milestone, or under another task as a sub-task; a milestone to another project; a project stays under the portfolio. Its kind must suit the new parent (project > milestone > task > sub-task). It keeps its id, status, dates, priority, assignee, dependencies and its board. `index` (0-based) puts it at that place among the new siblings, left to right; default last. Cannot be undone.',
    input_schema: { type: 'object', properties: { id: { type: 'string' }, new_parent_id: { type: 'string' }, index: { type: 'number', description: '0-based place among the new siblings, left to right (default: last)' } }, required: ['id', 'new_parent_id'] },
    run: (a) => {
      const n = needNode(a.id), p = needNode(a.new_parent_id)
      if (n.id === ROOT_ID) throw new Error('The portfolio cannot be moved')
      const why = reparentProblem(n, p, nodes())
      if (why) throw new Error(why)
      if (n.parentId === p.id && typeof a.index !== 'number') return describeNode(n)
      const kids = deriveBoard(nodes()).kids
      const sibs = (kids.get(p.id) ?? []).filter((k) => k.id !== n.id).sort((x, y) => x.x - y.x || x.y - y.y)
      const idx = typeof a.index === 'number' && Number.isFinite(a.index) ? Math.max(0, Math.min(Math.floor(a.index), sibs.length)) : sibs.length
      // a spot between the neighbours it goes between (cards the person placed are never pushed aside)
      const spot = idx >= sibs.length || !sibs.length
        ? nextChildSpot(p, new Map([...kids].map(([k, v]) => [k, v.filter((c) => c.id !== n.id)])))
        : idx === 0 ? { x: sibs[0].x - 250, y: sibs[0].y } : { x: Math.round((sibs[idx - 1].x + sibs[idx].x) / 2), y: sibs[idx].y + 40 }
      useBoardStore.getState().reparentNode(n.id, p.id, spot.x, spot.y)
      return describeNode(nodes()[n.id])
    },
  },
  {
    name: 'delete_element',
    description: 'Delete a board element: page, note, sticky, shape, table, checklist, kanban, diagram, image, arrow (connector) or swimlane board. Deleting a swimlane board deletes the steps on it and the arrows between them; deleting anything removes arrows to it, and things placed on a deleted page\'s board. Cannot be undone.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    run: (a) => {
      const id = str(a.id, 'id'), e = elements().find((x) => x.id === id)
      if (!e) throw new Error(`No element with id ${id}${nodes()[id] ? ' (that is a work item: use delete_work_item)' : ''}`)
      useElementStore.getState().remove(id)
      // what hung off it goes too: arrows left without an end, and boards opened inside it (same clean-up as the app)
      useElementStore.getState().prune(new Set(Object.keys(nodes())))
      return { deleted: id, kind: e.kind }
    },
  },
  {
    name: 'move_element',
    description: 'Move a board element to another board: a work item\'s (its id) or a page\'s / plan\'s / table row\'s (its page key). A swimlane board takes its steps and the arrows between them along. Optional x, y = where its top-left lands (default: a clear spot). Arrows themselves move with their ends. Cannot be undone.',
    input_schema: { type: 'object', properties: { id: { type: 'string' }, to_board_of: { type: 'string', description: 'Work item id, or a page key: a page or plan element id, or tableId:rowId.' }, x: { type: 'number' }, y: { type: 'number' } }, required: ['id', 'to_board_of'] },
    run: (a) => {
      const id = str(a.id, 'id'), e = elements().find((x) => x.id === id)
      if (!e) throw new Error(`No element with id ${id}`)
      if (e.kind === 'connector') throw new Error('An arrow goes where its ends are; move one of them instead')
      const b = needBoard(a.to_board_of)
      // never onto a board that is inside the element itself (a page onto a page on its own board): it would hang from nothing
      const els = elements()
      for (let cur: string | undefined = b.id, i = 0; cur && !nodes()[cur] && i < 60; i++) {
        if (cur.split(':')[0] === id) throw new Error('That board is inside the element being moved')
        cur = els.find((x) => x.id === cur!.split(':')[0])?.scopeId
      }
      const at = typeof a.x === 'number' && typeof a.y === 'number' ? { x: Math.round(a.x), y: Math.round(a.y) } : clearSpot(b)
      if (!owningNodeId(b.id, nodes(), els)) throw new Error('That board does not belong to any work item')
      useElementStore.getState().moveToBoard(id, b.id, at.x, at.y)
      return describeElement(elements().find((x) => x.id === id)!)
    },
  },
  {
    name: 'link_dependency',
    description: 'Finish-to-start dependency: `after_id` cannot start until `before_id` is done. Drives waiting / out-of-sequence states and project_health bottlenecks. Refused if it would make a loop.',
    input_schema: { type: 'object', properties: { before_id: { type: 'string' }, after_id: { type: 'string' } }, required: ['before_id', 'after_id'] },
    run: (a) => {
      const pred = needNode(a.before_id), succ = needNode(a.after_id)
      if (pred.kind !== 'task' || succ.kind !== 'task') throw new Error('Dependencies link tasks')
      if ((succ.after ?? []).includes(pred.id)) return { already: true }
      const after = linkPatch(pred.id, succ.id, nodes())
      if (!after) throw new Error(`That would make a loop: "${succ.title}" already comes before "${pred.title}"`)
      useBoardStore.getState().updateNode(succ.id, { after })
      return describeNode(nodes()[succ.id])
    },
  },
  {
    name: 'unlink_dependency',
    description: 'Remove a finish-to-start dependency made with link_dependency.',
    input_schema: { type: 'object', properties: { before_id: { type: 'string' }, after_id: { type: 'string' } }, required: ['before_id', 'after_id'] },
    run: (a) => {
      const succ = needNode(a.after_id), pred = str(a.before_id, 'before_id')
      if (!(succ.after ?? []).includes(pred)) return { already: true }
      useBoardStore.getState().updateNode(succ.id, { after: succ.after.filter((x) => x !== pred) })
      return describeNode(nodes()[succ.id])
    },
  },
  {
    name: 'undo',
    description: 'Take back the most recent change made on this device (a person\'s Cmd/Ctrl+Z).',
    input_schema: { type: 'object', properties: {} },
    run: () => ({ undone: undo() }),
  },
  {
    name: 'redo',
    description: 'Re-apply the change that was just undone.',
    input_schema: { type: 'object', properties: {} },
    run: () => ({ redone: redo() }),
  },
  {
    name: 'duplicate',
    description: 'Copy a work item (with everything under it) or a board element and place the copy at x, y. Pass exactly one of `id` (work item) or `element_id`. A work item copy goes beside the original, under the same parent.',
    input_schema: { type: 'object', properties: { id: { type: 'string' }, element_id: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' } } },
    run: (a) => {
      const data = copyPayload({ elementId: optStr(a.element_id), nodeId: optStr(a.id) })
      if (!data) throw new Error('Nothing to copy with that id (the portfolio and arrows cannot be copied)')
      const src = optStr(a.id) ? nodes()[a.id as string] : elements().find((e) => e.id === a.element_id)
      const at = { x: typeof a.x === 'number' ? a.x : (src?.x ?? 0) + 40, y: typeof a.y === 'number' ? a.y : (src?.y ?? 0) + 40 }
      const made = pastePayload(data.json, at, { scopeId: (src && 'scopeId' in src ? src.scopeId : ROOT_ID), focusId: ROOT_ID, selectedNodeId: null, allowNodes: true })
      if (!made) throw new Error('The copy has nowhere to go')
      return made
    },
  },
]

/** What to hand a model as `tools`. */
export const TOOL_DEFS: ToolDef[] = TOOLS.map(({ run: _run, ...def }) => def)

/** Run one tool call. Never throws: a failure comes back as { error }, which is what a model needs to recover. */
export function callTool(name: string, args: Record<string, unknown> = {}): unknown {
  const tool = TOOLS.find((t) => t.name === name)
  if (!tool) return { error: `Unknown tool "${name}". Available: ${TOOLS.map((t) => t.name).join(', ')}` }
  try { return asAgent(() => tool.run(args)) } catch (e) { return { error: e instanceof Error ? e.message : String(e) } }
}
