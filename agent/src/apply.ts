import './shims/env'
import { readFileSync } from 'node:fs'
import { resolveCaller } from './auth'
import { ancOnly, authorize, authorizeAuthor, commit, diff, hydrate, load, type Change } from './workspace'
import { callTool } from '@/ai/tools'
import { tableOps } from '@/lib/table'
import { useBoardStore } from '@/store/useBoardStore'
import { useElementStore } from '@/store/useElementStore'
import type { BoardNode } from '@/types'

/**
 * Apply an update brief (format: agent/BRIEF.md "updates") to a workspace that already has the work on it.
 *   node dist/apply.js <update.json> [--commit]
 * Every id is checked before anything runs. Changes go through the app's own tools; notes are appended, never
 * replaced; nothing is deleted (`remove_suggested` is only listed). A status change does not invent actual dates:
 * a date the app stamps today is cleared unless the brief gave one. Dry run unless --commit; logged, revertable.
 */
type Fields = { status?: string; priority?: string | null; start?: string | null; end?: string | null; actual_start?: string | null; actual_end?: string | null; title?: string; assignee?: string }
type Upd = { as_of: string; update?: (Fields & { id: string; note?: string })[]; add?: (Fields & { parent_id: string; ref?: string; title: string; after?: string[]; notes?: string; hard_deadline?: boolean; subtasks?: { title: string; status: string }[] })[]
  move?: { id: string; new_parent_id: string }[]; link?: { before_id: string; after_id: string }[]; pages?: { attach_to: string; title: string; body: string }[]
  table_rows?: { table_id: string; values: Record<string, string> }[]; risks?: { register_id: string; row?: number; status?: string; risk?: string; probability?: string; impact?: string; mitigation_task_id?: string }[]
  remove_suggested?: { id: string; why: string }[] }

const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--'))
if (!file) { console.error('usage: apply.js <update.json> [--commit]'); process.exit(1) }
const u = JSON.parse(readFileSync(file, 'utf8')) as Upd
const run = (name: string, a: Record<string, unknown>): Record<string, unknown> => {
  const r = callTool(name, a) as Record<string, unknown> | undefined
  if (r && typeof r === 'object' && 'error' in r) throw new Error(`${name} ${JSON.stringify(a).slice(0, 160)} -> ${String(r.error)}`)
  return r ?? {}
}
const who = (a?: string): string | undefined => (!a ? undefined : a === 'me' ? 'Nyan' : a.startsWith('you') ? 'Assistant' : a)

const c = await resolveCaller(process.env.PP_AGENT_TOKEN)
const base = await load(c)
hydrate(c, base)
const nodes = (): Record<string, BoardNode> => useBoardStore.getState().nodes
const els = () => useElementStore.getState().elements
const id: Record<string, string> = {} // new ref -> board id
const R = (x: string): string => id[x] ?? x

// 0. every id must exist (or be a ref added in this brief)
const refs = new Set((u.add ?? []).map((a) => a.ref).filter(Boolean) as string[])
const known = (x: string): boolean => !!nodes()[x] || refs.has(x) || els().some((e) => e.id === x)
const missing = [...(u.update ?? []).map((x) => x.id), ...(u.add ?? []).flatMap((x) => [x.parent_id, ...(x.after ?? [])]), ...(u.move ?? []).flatMap((x) => [x.id, x.new_parent_id]),
  ...(u.link ?? []).flatMap((x) => [x.before_id, x.after_id]), ...(u.pages ?? []).map((x) => x.attach_to), ...(u.table_rows ?? []).map((x) => x.table_id),
  ...(u.risks ?? []).flatMap((x) => [x.register_id, ...(x.mitigation_task_id ? [x.mitigation_task_id] : [])])].filter((x) => !known(x))
if (missing.length) { console.error(`Refusing: unknown ids ${[...new Set(missing)].join(', ')}`); process.exit(1) }

// a task's fields, without inventing actual dates
const setFields = (nid: string, f: Fields): void => {
  const n = nodes()[nid], isTask = n.kind === 'task', had = { s: n.actualStart, e: n.actualEnd }
  const p: Record<string, unknown> = { id: nid }
  if (f.title) p.title = f.title
  if (f.assignee !== undefined) p.assignee = who(f.assignee) ?? ''
  if (f.priority !== undefined && f.priority !== null && (isTask || n.kind === 'project')) p.priority = f.priority
  if (f.status && isTask) p.status = f.status
  for (const k of ['start', 'end'] as const) if (typeof f[k] === 'string') p[k] = f[k]
  if (isTask) for (const k of ['actual_start', 'actual_end'] as const) if (typeof f[k] === 'string') p[k] = f[k]
  if (Object.keys(p).length > 1) run('update_work_item', p)
  if (!isTask) return
  const now = nodes()[nid], clear: Record<string, unknown> = {}
  if (now.actualStart && !had.s && !f.actual_start) clear.actual_start = ''
  if (now.actualEnd && !had.e && !f.actual_end) clear.actual_end = ''
  if (Object.keys(clear).length) run('update_work_item', { id: nid, ...clear })
}
const note = (on: string, text: string): void => {
  const s = els().find((e) => e.scopeId === on && e.kind === 'sticky')
  if (s) run('update_element', { id: s.id, append: `\n\n${u.as_of}: ${text}` })
  else run('add_note', { on_board_of: on, text: `${u.as_of}: ${text}`, kind: 'sticky' })
}
const counts = { updated: 0, notes: 0, added: 0, subtasks: 0, moved: 0, links: 0, pages: 0, rows: 0, risks: 0 }

for (const x of u.update ?? []) { setFields(x.id, x); counts.updated++; if (x.note) { note(x.id, x.note); counts.notes++ } }
for (const a of u.add ?? []) {
  const nid = String(run('add_work_item', { parent_id: R(a.parent_id), title: a.title }).id)
  if (a.ref) id[a.ref] = nid
  counts.added++
  for (const s of a.subtasks ?? []) { const sid = String(run('add_work_item', { parent_id: nid, title: s.title }).id); run('update_work_item', { id: sid, status: s.status }); counts.subtasks++ }
  const leaf = !(a.subtasks ?? []).length
  setFields(nid, { ...a, status: leaf ? a.status ?? undefined : undefined })
  const text = [a.hard_deadline && a.end ? `⚑ Firm deadline ${a.end}` : '', a.notes ?? ''].filter(Boolean).join('\n\n')
  if (text) run('add_note', { on_board_of: nid, text, kind: 'sticky' })
}
for (const a of u.add ?? []) for (const b of a.after ?? []) { run('link_dependency', { before_id: R(b), after_id: R(a.ref ?? '') }); counts.links++ }
for (const m of u.move ?? []) { run('move_work_item', { id: R(m.id), new_parent_id: R(m.new_parent_id) }); counts.moved++ }
for (const l of u.link ?? []) { run('link_dependency', { before_id: R(l.before_id), after_id: R(l.after_id) }); counts.links++ }
for (const p of u.pages ?? []) { run('add_page', { on_board_of: R(p.attach_to), title: p.title, text: p.body }); counts.pages++ }
for (const r of u.table_rows ?? []) {
  const t = els().find((e) => e.id === r.table_id)
  // a select value the column doesn't offer yet becomes one of its choices, as typing it in the app would
  if (t?.kind === 'table') for (const [k, v] of Object.entries(r.values)) { const col = t.columns.find((cc) => cc.name.toLowerCase() === k.toLowerCase()); if (col?.type === 'select' && v) tableOps.ensureOption(t.id, col.id, v) }
  run('table_add_row', { table_id: r.table_id, values: Object.fromEntries(Object.entries(r.values).filter(([, v]) => v !== '')) }); counts.rows++
}
for (const k of u.risks ?? []) {
  if (k.row) { run('table_set_cell', { table_id: k.register_id, row: k.row, column: 'Status', value: k.status ?? '' }); counts.risks++; continue }
  run('table_add_row', { table_id: k.register_id, values: { Risk: k.risk, Probability: k.probability, Impact: k.impact, Strategy: 'Mitigate', Status: k.status ?? 'Watching', 'Mitigation task': k.mitigation_task_id ? R(k.mitigation_task_id) : '' } }); counts.risks++
}

const changes: Change[] = diff(base)
changes.push(...ancOnly(base, changes))
console.log(JSON.stringify(counts), `\n${changes.length} items to write`)
for (const x of u.remove_suggested ?? []) console.log(`  suggested removal (NOT done): ${x.id} "${nodes()[x.id]?.title}" — ${x.why}`)
authorize(c, changes); authorizeAuthor(c, changes)
if (!args.includes('--commit')) { console.log('dry run OK; nothing written. Re-run with --commit.'); process.exit(0) }
changes.sort((a, b) => (a.store === b.store ? 0 : a.store === 'n' ? -1 : 1))
const out: string[] = []
for (let i = 0; i < changes.length; i += 350) out.push(String(await commit(c, base, changes.slice(i, i + 350), { tool: 'apply_update', args: { as_of: u.as_of, batch: i / 350 + 1 } })))
console.log(`done. change ids: ${out.join(' ')}`)
process.exit(0)
