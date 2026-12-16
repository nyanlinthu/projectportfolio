import './shims/env'
import { resolveCaller } from './auth'
import { runTool } from './tools'

/** One tool call against the token's workspace, same path as the MCP server: node dist/call.js <tool> '<json args>' */
const [name, raw] = process.argv.slice(2)
if (!name) { console.error("usage: call.js <tool> '<json>'"); process.exit(1) }
const c = await resolveCaller(process.env.PP_AGENT_TOKEN)
const out = JSON.stringify(await runTool(c, name, raw ? JSON.parse(raw) : {}), null, 1)
process.stdout.write(out + '\n', () => process.exit(0)) // exit only once stdout has flushed (large outlines)
