import './shims/env'
import { resolveCaller } from './auth'
import { ancOnly, authorize, commit, diff, hydrate, load, type Change } from './workspace'
import { callTool } from '@/ai/tools'
import { deriveBoard, nextChildSpot } from '@/lib/board'
import { computeTable } from '@/lib/table'
import { ROOT_ID, useBoardStore } from '@/store/useBoardStore'
import { useElementStore } from '@/store/useElementStore'
import type { BoardNode, NodeKind } from '@/types'

/**
 * Put several projects under one new project. Each project becomes a milestone of it and everything under it
 * moves down one level (its milestones become sub-milestones, i.e. tasks with tasks; tasks stay tasks). Ids,
 * statuses, dates, dependencies and boards are kept. Their risk registers are merged into the new project's one
 * (a register only shows on a project). Dry run unless --commit; writes are logged and revertable.
 *   node dist/regroup.js --title "Study" <projectId> <projectId> … [--commit]
 */
const args = process.argv.slice(2)
const title = args[args.indexOf('--title') + 1]
const ids = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--title')
const doCommit = args.includes('--commit')
if (!title || !ids.length) { console.error('usage: regroup.js --title T <projectId…> [--commit]'); process.exit(1) }

const run = (name: string, a: Record<string, unknown>): Record<string, unknown> => {
  const r = callTool(name, a) as Record<string, unknown> | undefined
  if (r && typeof r === 'object' && 'error' in r) throw new Error(`${name}: ${String(r.error)}`)
  return r ?? {}
}
const c = await resolveCaller(process.env.PP_AGENT_TOKEN)
const base = await load(c)
hydrate(c, base)
const nodes = (): Record<string, BoardNode> => useBoardStore.getState().nodes
for (const id of ids) if (nodes()[id]?.kind !== 'project') { console.error(`${id} is not a project`); process.exit(1) }
const leafTasks = (): BoardNode[] => { const k = deriveBoard(nodes()).kids; return Object.values(nodes()).filter((n) => n.kind === 'task' && !(k.get(n.id)?.length)) }
const before = leafTasks().map((t) => `${t.id}:${t.status}`).sort().join()

const top = String(run('add_work_item', { parent_id: ROOT_ID, title }).id)
const DOWN: Record<NodeKind, NodeKind> = { portfolio: 'portfolio', project: 'milestone', milestone: 'task', task: 'task' }
for (const id of ids) {
  const spot = nextChildSpot(nodes()[top], deriveBoard(nodes()).kids)
  useBoardStore.getState().reparentNode(id, top, spot.x, spot.y)
  const next = { ...nodes() }
  const walk = (nid: string): void => {
    const n = next[nid]
    const kind = DOWN[n.kind]
    const m: BoardNode = { ...n, kind, updatedAt: Date.now() }
    if (n.kind === 'project') { delete m.priority; delete m.lane; delete m.lanes; delete m.laneDir }
    next[nid] = m
    for (const k of Object.values(next)) if (k.parentId === nid) walk(k.id)
  }
  walk(id)
  // a former milestone with nothing under it is now a plain task: it needs a status like any task
  const k = deriveBoard(next).kids
  for (const n of Object.values(next)) if (n.kind === 'task' && !n.status && !(k.get(n.id)?.length)) next[n.id] = { ...n, status: 'backlog' }
  useBoardStore.setState({ nodes: next })
}

// merge the risk registers into the new project's
const regs = useElementStore.getState().elements.filter((e) => e.kind === 'table' && e.kit === 'risks' && ids.includes(e.scopeId ?? ''))
let merged = 0
if (regs.length) {
  const to = String(run('add_plan', { project_id: top, template: 'risks' }).id)
  let first = true
  for (const r of regs) {
    if (r.kind !== 'table') continue
    const shown = computeTable(r)
    r.rows.forEach((row, ri) => {
      if (!Object.values(row.cells).some(Boolean)) return
      const values: Record<string, string> = {}
      r.columns.forEach((col, ci) => { const v = row.cells[col.id]; if (v && !['created_time', 'edited_time', 'created_by', 'edited_by'].includes(col.type)) values[col.name] = v; void shown[ri]?.[ci] })
      if (first) { for (const [k2, v] of Object.entries(values)) run('table_set_cell', { table_id: to, row: 1, column: k2, value: v }); first = false }
      else run('table_add_row', { table_id: to, values })
      merged++
    })
    run('delete_element', { id: r.id })
  }
}

const after = leafTasks().map((t) => `${t.id}:${t.status}`).sort().join()
const changes: Change[] = diff(base)
changes.push(...ancOnly(base, changes))
console.log(`"${title}" ${top}: ${ids.length} projects -> milestones; ${regs.length} risk registers merged (${merged} risks); ${changes.length} items to write`)
if (before !== after) { console.error('Refusing: the set of tasks or their statuses would change'); process.exit(1) }
authorize(c, changes)
if (!doCommit) { console.log('dry run OK; nothing written. Re-run with --commit.'); process.exit(0) }
changes.sort((a, b) => (a.store === b.store ? 0 : a.store === 'n' ? -1 : 1))
const out: string[] = []
for (let i = 0; i < changes.length; i += 350) out.push(String(await commit(c, base, changes.slice(i, i + 350), { tool: 'regroup', args: { title, ids, batch: i / 350 + 1 } })))
console.log(`done. change ids: ${out.join(' ')}`)
process.exit(0)
