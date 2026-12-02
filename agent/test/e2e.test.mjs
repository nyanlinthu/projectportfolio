// End-to-end against the Firestore emulator: a real MCP client talks to dist/stdio.js.
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 PP_FIREBASE_PROJECT=demo-projectportfolio npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

if (!process.env.FIRESTORE_EMULATOR_HOST) { console.log('skipped: set FIRESTORE_EMULATOR_HOST'); process.exit(0) }
const env = { ...process.env }
execFileSync('node', ['test/seed.mjs'], { env, stdio: 'inherit' })
const mint = (member) => /ppa_\S+/.exec(execFileSync('node', ['dist/token.js', 'create', '--workspace', 'w-test', '--member', member], { env }).toString())[0]
initializeApp({ projectId: env.PP_FIREBASE_PROJECT })
const db = getFirestore()

async function connect(token) {
  const c = new Client({ name: 'test', version: '1' })
  await c.connect(new StdioClientTransport({ command: 'node', args: ['dist/stdio.js'], env: { ...env, PP_AGENT_TOKEN: token } }))
  const call = async (name, args = {}) => { const r = await c.callTool({ name, arguments: args }); return { ...r, json: (() => { try { return JSON.parse(r.content[0].text) } catch { return r.content[0].text } })() } }
  return { c, call }
}

test('manager agent: read, write, health, revert', async () => {
  const { c, call } = await connect(mint('man@example.com'))
  const names = (await c.listTools()).tools.map((t) => t.name)
  assert.ok(names.includes('update_work_item') && names.includes('project_health') && names.includes('revert_change'))
  assert.ok(!names.includes('undo'))

  const outline = (await call('get_outline')).json
  assert.equal(outline.children[0].title, 'Website relaunch')

  const up = (await call('update_work_item', { id: 't1', status: 'done' })).json
  assert.ok(up.change_id, JSON.stringify(up))
  const stored = (await db.doc('workspaces/w-test/nodes/t1').get()).data()
  assert.equal(stored.status, 'done')
  assert.deepEqual(stored.anc, ['portfolio', 'p1', 'm1', 't1'])

  const added = (await call('add_work_item', { parent_id: 'm1', title: 'QA pass' })).json
  const newId = added.result.id
  assert.deepEqual((await db.doc(`workspaces/w-test/nodes/${newId}`).get()).data().anc, ['portfolio', 'p1', 'm1', newId])

  const h = (await call('project_health', { root_id: 'p1' })).json
  assert.equal(h.blocked[0].id, 't4')
  assert.ok(h.longest_open_dependency_chain.length >= 2)

  const rv = (await call('revert_change', { change_id: up.change_id })).json
  assert.ok(rv.reverted, JSON.stringify(rv))
  assert.equal((await db.doc('workspaces/w-test/nodes/t1').get()).data().status, 'doing')
  const again = await call('revert_change', { change_id: up.change_id })
  assert.ok(again.isError)
  await c.close()
})

test('manager agent: checklist, charter text, workflow, dependencies', async () => {
  const { c, call } = await connect(mint('man@example.com'))
  const cl = (await call('add_checklist', { on_board_of: 'm1', title: 'Launch', items: ['DNS', 'SSL'] })).json
  const clId = cl.result.id
  const up = (await call('update_checklist', { id: clId, tick: ['dns'], add: ['Analytics'], remove: [2] })).json
  assert.deepEqual(up.result.items.map((i) => [i.text, i.done]), [['DNS', true], ['Analytics', false]])
  const stored = (await db.doc(`workspaces/w-test/elements/${clId}`).get()).data()
  assert.deepEqual(stored.anc, ['portfolio', 'p1', 'm1'])

  await call('add_plan', { project_id: 'p1', template: 'charter' })
  const charter = (await call('search', { query: 'Project charter' })).json.find((h) => h.title === 'Project charter')
  assert.ok(charter, 'charter page exists')
  const ed = (await call('update_element', { id: charter.id, append: 'Sponsor: Jane' })).json
  assert.match(ed.result.text, /Sponsor: Jane$/)

  const wf = (await call('add_workflow', { on_board_of: 'p1', title: 'Approval', lanes: ['PM', 'Sponsor'], steps: [{ lane: 'PM', text: 'Draft', shape: 'round' }, { lane: 'Sponsor', text: 'Approve?', shape: 'diamond' }, { lane: 'PM', text: 'Publish' }] })).json
  assert.equal(wf.result.step_ids.length, 3)
  assert.equal(wf.result.arrow_ids.length, 2)

  const loop = await call('link_dependency', { before_id: 't3', after_id: 't1' })
  assert.ok(loop.isError && /loop/.test(loop.content[0].text))
  const dep = (await call('link_dependency', { before_id: 't4', after_id: 't3' })).json
  assert.deepEqual(dep.result.after.sort(), ['t2', 't4'])
  assert.ok(!(await call('unlink_dependency', { before_id: 't4', after_id: 't3' })).isError)
  await c.close()
})

test('delete takes its board with it, and revert brings both back', async () => {
  const { c, call } = await connect(mint('man@example.com'))
  const before = (await db.collection('workspaces/w-test/elements').get()).docs.filter((d) => d.data().anc?.includes('m1')).length
  assert.ok(before > 0)
  const del = (await call('delete_work_item', { id: 'm1' })).json
  assert.ok(del.change_id)
  const left = (await db.collection('workspaces/w-test/elements').get()).docs.filter((d) => d.data().anc?.includes('m1')).length
  assert.equal(left, 0, 'notes/checklists on the deleted card are gone too')
  const rv = (await call('revert_change', { change_id: del.change_id })).json
  assert.ok(rv.reverted, JSON.stringify(rv))
  assert.ok((await db.doc('workspaces/w-test/nodes/t1').get()).exists)
  const back = (await db.collection('workspaces/w-test/elements').get()).docs.filter((d) => d.data().anc?.includes('m1')).length
  assert.equal(back, before)
  await c.close()
})

test('move_work_item, delete_element, move_element: rules, anc, revert', async () => {
  const { c, call } = await connect(mint('man@example.com'))
  const anc = async (col, id) => (await db.doc(`workspaces/w-test/${col}/${id}`).get()).data()?.anc
  const m2 = (await call('add_work_item', { parent_id: 'p1', title: 'Build' })).json.result.id
  const note = (await call('add_note', { on_board_of: 't3', text: 'on t3 board' })).json.result.id
  // kind rules and own-subtree refusal
  assert.ok((await call('move_work_item', { id: 't3', new_parent_id: 'p1' })).isError, 'a task cannot hang under a project')
  assert.ok((await call('move_work_item', { id: 'm1', new_parent_id: 't1' })).isError)
  const sub = (await call('add_work_item', { parent_id: 't3', title: 'Sub' })).json.result.id
  const own = await call('move_work_item', { id: 't3', new_parent_id: sub })
  assert.ok(own.isError && /own branch/.test(own.content[0].text), own.content[0].text)
  // task -> other milestone keeps its fields; its sub-task and the note on its board get the new anc
  const mv = (await call('move_work_item', { id: 't3', new_parent_id: m2, index: 0 })).json
  assert.ok(mv.change_id, JSON.stringify(mv))
  const t3 = (await db.doc('workspaces/w-test/nodes/t3').get()).data()
  assert.equal(t3.parentId, m2); assert.deepEqual(t3.after, ['t2']); assert.equal(t3.end, '2026-01-01')
  assert.deepEqual(t3.anc, ['portfolio', 'p1', m2, 't3'])
  assert.deepEqual(await anc('nodes', sub), ['portfolio', 'p1', m2, 't3', sub])
  assert.deepEqual(await anc('elements', note), ['portfolio', 'p1', m2, 't3'])
  // task under another task = sub-task
  const st = (await call('move_work_item', { id: 't4', new_parent_id: 't1' })).json
  assert.equal(st.result.parent_id, 't1')
  assert.ok((await call('revert_change', { change_id: st.change_id })).json.reverted)
  // revert puts the tree and the anc back
  assert.ok((await call('revert_change', { change_id: mv.change_id })).json.reverted)
  assert.equal((await db.doc('workspaces/w-test/nodes/t3').get()).data().parentId, 'm1')
  assert.deepEqual(await anc('elements', note), ['portfolio', 'p1', 'm1', 't3'])

  // a swimlane board moves with its steps and arrows, then is deleted with them
  const wf = (await call('add_workflow', { on_board_of: 'm1', title: 'Flow', lanes: ['A', 'B'], steps: [{ lane: 'A', text: 'One' }, { lane: 'B', text: 'Two' }] })).json.result
  const me = (await call('move_element', { id: wf.pool_id, to_board_of: m2, x: 1000, y: 500 })).json
  assert.ok(me.change_id, JSON.stringify(me))
  for (const id of [wf.pool_id, ...wf.step_ids, ...wf.arrow_ids]) {
    const d = (await db.doc(`workspaces/w-test/elements/${id}`).get()).data()
    assert.equal(d.scopeId, m2, id); assert.deepEqual(d.anc, ['portfolio', 'p1', m2])
  }
  assert.equal((await db.doc(`workspaces/w-test/elements/${wf.pool_id}`).get()).data().x, 1000)
  assert.ok((await call('move_element', { id: wf.arrow_ids[0], to_board_of: 'm1' })).isError, 'arrows go with their ends')
  const de = (await call('delete_element', { id: wf.pool_id })).json
  assert.ok(de.change_id && de.changed_items === 4, JSON.stringify(de))
  for (const id of [wf.pool_id, ...wf.step_ids, ...wf.arrow_ids]) assert.ok(!(await db.doc(`workspaces/w-test/elements/${id}`).get()).exists)
  assert.ok((await call('revert_change', { change_id: de.change_id })).json.reverted)
  assert.ok((await db.doc(`workspaces/w-test/elements/${wf.arrow_ids[0]}`).get()).exists)
  assert.ok((await call('delete_element', { id: 'nope' })).isError)
  // the workflow's arrows are elbows, and its lanes are sized to the steps
  assert.equal((await db.doc(`workspaces/w-test/elements/${wf.arrow_ids[0]}`).get()).data().route, 'orthogonal')
  await call('delete_work_item', { id: m2 }); await call('delete_work_item', { id: sub })
  await c.close()
})

test('moving a date moves what waits on it, as one revertable change', async () => {
  const { c, call } = await connect(mint('man@example.com'))
  const node = async (id) => (await db.doc(`workspaces/w-test/nodes/${id}`).get()).data()
  // t1 -> t2 -> t3 (seeded links); t2 starts 1 day after t1 ends, t3 2 days after t2
  await call('update_work_item', { id: 't3', start: '2026-12-13', end: '2026-12-14' })
  await call('update_work_item', { id: 't2', start: '2026-12-06', end: '2026-12-10' })
  await call('update_work_item', { id: 't1', start: '2026-12-01', end: '2026-12-04' })
  const before = { t2: await node('t2'), t3: await node('t3') }
  assert.equal(before.t3.start, '2026-12-13', 'set in order, nothing moved yet besides what was set')
  const mv = (await call('update_work_item', { id: 't1', start: '2026-12-04', end: '2026-12-07' })).json
  assert.ok(mv.change_id, JSON.stringify(mv))
  assert.deepEqual(mv.result.also_moved.map((x) => x.id).sort(), ['t2', 't3'])
  assert.equal(mv.changed_items, 3)
  assert.deepEqual([(await node('t2')).start, (await node('t2')).end], ['2026-12-09', '2026-12-13'])
  assert.deepEqual([(await node('t3')).start, (await node('t3')).end], ['2026-12-16', '2026-12-17'])
  assert.ok((await call('revert_change', { change_id: mv.change_id })).json.reverted)
  assert.equal((await node('t1')).start, '2026-12-01')
  assert.deepEqual([(await node('t2')).start, (await node('t3')).start], ['2026-12-06', '2026-12-13'])
  await c.close()
})

test('column tools and a risk register on the work', async () => {
  const { c, call } = await connect(mint('man@example.com'))
  const tid = (await call('add_plan', { project_id: 'p1', template: 'risks' })).json.result.id
  const cols = async () => (await db.doc(`workspaces/w-test/elements/${tid}`).get()).data().columns.map((x) => x.name)
  // remove, add (placed after a named column, with options), rename; each logged and revertable
  const rm = (await call('remove_column', { table_id: tid, name: 'Mitigation task' })).json
  assert.ok(rm.change_id && !(await cols()).includes('Mitigation task'), JSON.stringify(rm))
  const ad = (await call('add_column', { table_id: tid, name: 'Mitigation task', type: 'link', after: 'Status' })).json
  assert.ok(ad.change_id, JSON.stringify(ad))
  const names = await cols()
  assert.equal(names[names.indexOf('Status') + 1], 'Mitigation task')
  const sel = (await call('add_column', { table_id: tid, name: 'Phase', type: 'select', options: ['Plan', 'Build'] })).json
  assert.deepEqual((await db.doc(`workspaces/w-test/elements/${tid}`).get()).data().columns.at(-1).options.map((o) => o.name), ['Plan', 'Build'])
  assert.ok((await call('add_column', { table_id: tid, name: 'phase', type: 'text' })).isError, 'duplicate name refused')
  assert.ok((await call('add_column', { table_id: tid, name: 'X', type: 'nope' })).isError)
  const rn = (await call('rename_column', { table_id: tid, name: 'Phase', new_name: 'Stage' })).json
  assert.ok((await cols()).includes('Stage'))
  assert.ok((await call('revert_change', { change_id: rn.change_id })).json.reverted)
  assert.ok((await cols()).includes('Phase') && !(await cols()).includes('Stage'))
  assert.ok((await call('revert_change', { change_id: sel.change_id })).json.reverted)
  assert.ok(!(await cols()).includes('Phase'))
  assert.ok((await call('rename_column', { table_id: tid, name: 'Nope', new_name: 'Y' })).isError)
  // a High-impact open risk whose mitigation task is overdue shows in project_health; link cells take many ids
  await call('update_work_item', { id: 't4', start: '2026-01-01', end: '2026-01-05' })
  await call('table_add_row', { table_id: tid, values: { Risk: 'Vendor slips', Impact: 'High', 'Mitigation task': 't4, t3' } })
  const got = (await call('get_item', { id: tid })).json
  const row = got.rows.find((r) => r.values.Risk === 'Vendor slips')
  assert.deepEqual(row.values['Mitigation task'].map((x) => x.id), ['t4', 't3'])
  assert.ok(row.values['Mitigation task'].every((x) => x.title && x.title !== 'Deleted'), JSON.stringify(row.values))
  const h = (await call('project_health', { root_id: 'p1' })).json
  assert.ok(h.risk_signals.some((s) => s.risk === 'Vendor slips' && s.mitigation_task.id === 't4' && s.why === 'overdue'), JSON.stringify(h.risk_signals))
  await call('delete_element', { id: tid })
  await c.close()
})

test('render_view returns a PNG of the real board', { skip: !process.env.PP_TEST_RENDER }, async () => {
  const { c } = await connect(mint('man@example.com'))
  for (const view of ['tree', 'timeline']) {
    const r = await c.callTool({ name: 'render_view', arguments: { view, root_id: 'p1' } })
    assert.ok(!r.isError, JSON.stringify(r.content).slice(0, 300))
    const img = r.content.find((x) => x.type === 'image')
    assert.equal(img.mimeType, 'image/png')
    const buf = Buffer.from(img.data, 'base64')
    assert.ok(buf.length > 20_000, `a real picture, got ${buf.length} bytes`)
    if (process.env.PP_TEST_RENDER_OUT) (await import('node:fs')).writeFileSync(`${process.env.PP_TEST_RENDER_OUT}/${view}.png`, buf)
  }
  await c.close()
})

test('operator agent: only status of own tasks', async () => {
  const { c, call } = await connect(mint('op@example.com'))
  assert.ok(!(await call('update_work_item', { id: 't4', status: 'doing' })).isError)
  const rename = await call('update_work_item', { id: 't4', title: 'Renamed' })
  assert.ok(rename.isError && /operator/.test(rename.content[0].text))
  const junk = await call('update_work_item', { id: 't4', actual_end: 'x'.repeat(50) })
  assert.ok(junk.isError)
  const notMine = await call('update_work_item', { id: 't2', status: 'doing' })
  assert.ok(notMine.isError)
  assert.equal((await db.doc('workspaces/w-test/nodes/t2').get()).data().status, 'backlog')
  await c.close()
})

test('refused: no token, bad token, scoped member, removed member', async () => {
  const start = (tok) => { try { execFileSync('node', ['dist/stdio.js'], { env: { ...env, PP_AGENT_TOKEN: tok ?? '' }, input: '', timeout: 15000, stdio: 'pipe' }); return 0 } catch (e) { return e.status } }
  assert.equal(start(''), 1)
  assert.equal(start('ppa_' + 'x'.repeat(43)), 1)
  assert.throws(() => mint('sc@example.com'))
  const tok = mint('op@example.com')
  await db.doc('workspaces/w-test/members/u-op').delete()
  assert.equal(start(tok), 1)
})
