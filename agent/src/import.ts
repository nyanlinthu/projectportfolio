import './shims/env'
import { readFileSync } from 'node:fs'
import { resolveCaller } from './auth'
import { commit, diff, hydrate, load, authorize, authorizeAuthor, type Change } from './workspace'
import { callTool } from '@/ai/tools'
import { newColumn, newOption, newRow } from '@/lib/table'
import { topZ } from '@/lib/stack'
import { ROOT_ID, seedNodes, useBoardStore } from '@/store/useBoardStore'
import { useElementStore } from '@/store/useElementStore'
import type { BoardElement, ColumnType, TableColumn } from '@/types'

/**
 * Bulk import of a "board brief" JSON (format: docs/pa-intake-prompt.md) into one workspace.
 *   PP_FIREBASE_PROJECT=… PP_AGENT_TOKEN=… node dist/import.js <file.json> [--commit] [--root-title "Personal"]
 * Without --commit it is a dry run: everything is built in memory and checked, nothing is written.
 * It runs the app's own tools (same as the MCP server), so the result is what a person would get in the app.
 * Writes go through workspace.ts commit(): permission check, anc stamping, merge, and one revertable change-log
 * entry per batch (see list_changes / revert_change).
 */

type Task = { ref: string; title: string; status: string; priority: string | null; start: string | null; end: string | null; actual_start: string | null; actual_end: string | null; hard_deadline?: boolean; assignee?: string; after?: string[]; notes?: string; subtasks?: { title: string; status: string }[] }
type Brief = { projects: { ref: string; title: string; why?: string; milestones: { ref: string; title: string; end: string | null; hard_deadline?: boolean; tasks: Task[] }[]; pages?: { title: string; kind: string; attach_to: string; body: string }[]; tables?: { title: string; attach_to: string; columns: { name: string; type: string }[]; rows: Record<string, unknown>[] }[]; risks?: { risk: string; probability: string; impact: string; mitigation_task: string }[] }[] }

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--'))
const doCommit = args.includes('--commit')
const rootTitle = args.includes('--root-title') ? args[args.indexOf('--root-title') + 1] : undefined
if (!file) { console.error('usage: import.js <file.json> [--commit] [--root-title T]'); process.exit(1) }
const brief = JSON.parse(readFileSync(file, 'utf8')) as Brief

const run = (name: string, a: Record<string, unknown>): Record<string, unknown> => {
  const r = callTool(name, a) as Record<string, unknown> | undefined
  if (r && typeof r === 'object' && 'error' in r) throw new Error(`${name} ${JSON.stringify(a).slice(0, 200)} -> ${String(r.error)}`)
  return r ?? {}
}
const who = (a?: string): string | undefined => (!a ? undefined : a === 'me' ? 'Nyan' : a.startsWith('you') ? 'Assistant' : a)
const LEVEL: Record<string, string> = { low: 'Low', med: 'Medium', medium: 'Medium', high: 'High' }
const cell = (type: string, v: unknown): string => (v === null || v === undefined ? '' : type === 'checkbox' ? (v === true || v === 'true' || v === 'True' ? 'true' : '') : String(v))

const c = await resolveCaller(process.env.PP_AGENT_TOKEN)
const base = await load(c)
hydrate(c, base)
console.log(`workspace "${c.wsName}" (${c.wid}) as ${c.name} [${c.role}]: ${Object.keys(base.nodes).length} nodes, ${base.elements.length} elements before`)
if (Object.keys(base.nodes).length > 1) { console.error('Refusing: this workspace already has work items. The importer only fills an empty workspace.'); process.exit(1) }
if (!useBoardStore.getState().nodes[ROOT_ID]) useBoardStore.setState({ nodes: seedNodes() })
if (rootTitle) run('update_work_item', { id: ROOT_ID, title: rootTitle })

const id: Record<string, string> = {} // brief ref -> board id
const nodes = () => useBoardStore.getState().nodes
const placeGrid = (elId: string, scope: string, i: number): void => {
  const n = nodes()[scope]
  useElementStore.getState().update(elId, { x: (n?.x ?? 0) + 700 + (i % 4) * 360, y: (n?.y ?? 0) + Math.floor(i / 4) * 300 } as Partial<BoardElement>)
}
const counts = { projects: 0, milestones: 0, tasks: 0, subtasks: 0, notes: 0, pages: 0, tables: 0, rows: 0, risks: 0, deps: 0 }

// 1. tree (titles only)
for (const p of brief.projects) {
  id[p.ref] = String(run('add_work_item', { parent_id: ROOT_ID, title: p.title }).id); counts.projects++
  for (const m of p.milestones) {
    id[m.ref] = String(run('add_work_item', { parent_id: id[p.ref], title: m.title }).id); counts.milestones++
    for (const t of m.tasks) {
      id[t.ref] = String(run('add_work_item', { parent_id: id[m.ref], title: t.title, assignee: who(t.assignee) }).id); counts.tasks++
      for (const s of t.subtasks ?? []) {
        const sid = String(run('add_work_item', { parent_id: id[t.ref], title: s.title }).id); counts.subtasks++
        run('update_work_item', { id: sid, status: s.status })
      }
    }
  }
}
// 2. milestone dates first (moving a milestone moves its dated tasks, so tasks get their own dates after)
for (const p of brief.projects) for (const m of p.milestones) if (m.end) run('update_work_item', { id: id[m.ref], end: m.end })
// 3. task fields (a task with sub-tasks has no status of its own; its sub-tasks carry it)
for (const p of brief.projects) for (const m of p.milestones) for (const t of m.tasks) {
  const leaf = !(t.subtasks ?? []).length
  const patch: Record<string, unknown> = { id: id[t.ref] }
  if (leaf) patch.status = t.status
  if (leaf && t.priority) patch.priority = t.priority
  for (const k of ['start', 'end', 'actual_start', 'actual_end'] as const) if (t[k]) patch[k] = t[k]
  run('update_work_item', patch)
  // the app stamps today as the actual date when a status moves on; the brief has none, so don't invent one
  const clear: Record<string, unknown> = {}
  if (leaf && !t.actual_start && nodes()[id[t.ref]].actualStart) clear.actual_start = ''
  if (leaf && !t.actual_end && nodes()[id[t.ref]].actualEnd) clear.actual_end = ''
  if (Object.keys(clear).length) run('update_work_item', { id: id[t.ref], ...clear })
}
// 4. dependencies last, so date moves are already settled
for (const p of brief.projects) for (const m of p.milestones) for (const t of m.tasks) for (const a of t.after ?? []) { run('link_dependency', { before_id: id[a], after_id: id[t.ref] }); counts.deps++ }
// 5. notes: why on the project, task notes + firm deadlines on the task's board
for (const p of brief.projects) {
  if (p.why) { run('add_note', { on_board_of: id[p.ref], text: `Why: ${p.why}`, kind: 'sticky' }); counts.notes++ }
  for (const m of p.milestones) {
    if (m.hard_deadline && m.end) { run('add_note', { on_board_of: id[m.ref], text: `⚑ Firm deadline ${m.end}`, kind: 'sticky' }); counts.notes++ }
    for (const t of m.tasks) {
      const text = [t.hard_deadline && t.end ? `⚑ Firm deadline ${t.end}` : '', t.notes ?? ''].filter(Boolean).join('\n\n')
      if (text) { run('add_note', { on_board_of: id[t.ref], text, kind: 'sticky' }); counts.notes++ }
    }
  }
}
// 6. pages, laid out in a grid on the board they belong to
const perScope: Record<string, number> = {}
const slot = (scope: string): number => (perScope[scope] = (perScope[scope] ?? -1) + 1)
for (const p of brief.projects) for (const pg of p.pages ?? []) {
  const scope = id[pg.attach_to]
  const pid = String(run('add_page', { on_board_of: scope, title: pg.title, text: pg.body }).id); counts.pages++
  placeGrid(pid, scope, slot(scope))
}
// 7. tables: built with the app's own column/option/row constructors
for (const p of brief.projects) for (const tb of p.tables ?? []) {
  const scope = id[tb.attach_to]
  const columns: TableColumn[] = tb.columns.map((col) => {
    const cc = newColumn(col.name, col.type as ColumnType)
    if (col.type !== 'select') return cc
    const opts = [...new Set(tb.rows.map((r) => r[col.name]).filter((v) => v !== null && v !== undefined && v !== '').map(String))]
    return { ...cc, options: opts.map((o, i) => newOption(o, i)) }
  })
  const rows = tb.rows.map((r) => { const row = newRow(); tb.columns.forEach((col, i) => { const v = cell(col.type, r[col.name]); if (v) row.cells[columns[i].id] = v }); return row })
  const tid = useElementStore.getState().add({ kind: 'table', scopeId: scope, z: topZ(), x: 0, y: 0, title: tb.title, columns, rows } as Omit<BoardElement, 'id'> as never)
  placeGrid(tid, scope, slot(scope)); counts.tables++; counts.rows += rows.length
}
// 8. risks: the project's Risk register plan; "Mitigation task" links put the risk on the task
for (const p of brief.projects) {
  if (!(p.risks ?? []).length) continue
  const tid = String(run('add_plan', { project_id: id[p.ref], template: 'risks' }).id)
  p.risks!.forEach((r, i) => {
    const values = { Risk: r.risk, Probability: LEVEL[r.probability] ?? '', Impact: LEVEL[r.impact] ?? '', Strategy: 'Mitigate', Status: 'Watching', 'Mitigation task': id[r.mitigation_task] ?? '' }
    if (i === 0) for (const [k, v] of Object.entries(values)) run('table_set_cell', { table_id: tid, row: 1, column: k, value: v })
    else run('table_add_row', { table_id: tid, values })
    counts.risks++
  })
}

// check: everything in the brief landed with the fields asked for
const problems: string[] = []
for (const p of brief.projects) for (const m of p.milestones) {
  if (m.end && nodes()[id[m.ref]].end !== m.end) problems.push(`${m.ref} end ${nodes()[id[m.ref]].end} != ${m.end}`)
  for (const t of m.tasks) {
    const n = nodes()[id[t.ref]]
    for (const [k, nk] of [['start', 'start'], ['end', 'end'], ['actual_start', 'actualStart'], ['actual_end', 'actualEnd']] as const) if ((t[k] ?? undefined) !== ((n as never)[nk] ?? undefined)) problems.push(`${t.ref} ${k} ${(n as never)[nk]} != ${t[k]}`)
    if (!(t.subtasks ?? []).length && n.status !== t.status) problems.push(`${t.ref} status ${n.status} != ${t.status}`)
    for (const a of t.after ?? []) if (!(n.after ?? []).includes(id[a])) problems.push(`${t.ref} missing after ${a}`)
  }
}
const changes: Change[] = diff(base)
console.log(JSON.stringify(counts), `\n${changes.length} items to write`)
if (problems.length) { console.error(`${problems.length} mismatches:\n` + problems.slice(0, 40).join('\n')); process.exit(1) }
authorize(c, changes); authorizeAuthor(c, changes)
if (!doCommit) { console.log('dry run OK; nothing written. Re-run with --commit.'); process.exit(0) }

// nodes first (parents before children keeps anc stamping simple), then elements; ≤ 350 per transaction
changes.sort((a, b) => (a.store === b.store ? 0 : a.store === 'n' ? -1 : 1))
const ids: string[] = []
for (let i = 0; i < changes.length; i += 350) {
  const part = changes.slice(i, i + 350)
  const cid = await commit(c, base, part, { tool: 'import_brief', args: { file: file.split('/').pop(), batch: i / 350 + 1 } })
  if (cid) ids.push(cid)
  console.log(`batch ${i / 350 + 1}: ${part.length} items, change ${cid}`)
}
console.log(`done. change ids (revert_change, newest last): ${ids.join(' ')}`)
process.exit(0)
