import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRunAuthority } from '../../../src/server/agent/run-authority.js'

// MCP servers (stdio and HTTP), routines, the web and the live activity line, through the real harness with a scripted model
const dir = mkdtempSync(join(tmpdir(), 'zod-reach-'))
const was = {
  ZOD_AGENT_DB: process.env.ZOD_AGENT_DB,
  ZOD_DATA_DIR: process.env.ZOD_DATA_DIR,
  ZOD_FILES_DIR: process.env.ZOD_FILES_DIR,
}
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_FILES_DIR = join(dir, 'files')

let H, faux, fx, db, mcp, http
const settings = { llmBaseUrl: 'http://faux.local/v1', llmModel: 'faux-1', llmApiKey: '' }
const ECHO = join(import.meta.dir, '../../fixtures/mcp-echo-server.js')

beforeAll(async () => {
  db = await import('../../../src/server/core/settings.js')
  db.saveSettings(settings)
  mcp = await import('../../../src/server/connectors/mcp-client.js')
  fx = await import('../../helpers/faux.js')
  H = await (await import('../../helpers/agent-under-test.js')).loadAgent()
  faux = fx.fauxProvider({ provider: 'custom', models: [{ id: 'faux-1' }] })
  H.__useProvider(() => faux.provider)
  H.setAgentHub({ broadcastChat: () => {} })
  // a Streamable HTTP MCP server (JSON answers, a session id) and a plain page for web_fetch
  http = Bun.serve({
    port: 0,
    async fetch(req) {
      const u = new URL(req.url)
      if (u.pathname === '/page')
        return new Response(
          '<html><head><title>Hello page</title></head><body><nav>menu</nav><main><h1>Prices</h1><p>A widget costs <b>12 USD</b>.</p><a href="/more">More</a></main></body></html>',
          { headers: { 'content-type': 'text/html' } },
        )
      if (u.pathname !== '/mcp') return new Response('no', { status: 404 })
      if (req.method !== 'POST') return new Response(null, { status: 200 })
      const m = await req.json()
      if (m.id == null) return new Response(null, { status: 202 })
      const reply = (result) =>
        Response.json({ jsonrpc: '2.0', id: m.id, result }, { headers: { 'mcp-session-id': 'S1' } })
      if (m.method === 'initialize')
        return reply({ protocolVersion: '2025-03-26', capabilities: {}, serverInfo: { name: 'web', version: '1' } })
      if (req.headers.get('mcp-session-id') !== 'S1') return new Response('no session', { status: 400 })
      if (m.method === 'tools/list')
        return reply({
          tools: [
            {
              name: 'weather',
              description: 'The weather in a city',
              inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
            },
          ],
        })
      if (m.method === 'tools/call')
        return reply({ content: [{ type: 'text', text: `Sunny in ${m.params.arguments.city}` }] })
      return reply({})
    },
  })
})
afterAll(async () => {
  mcp.stopMcp()
  await H.closeAgent()
  http.stop(true)
  rmSync(dir, { recursive: true, force: true })
})

const call = (name, args, id) =>
  fx.fauxAssistantMessage([fx.fauxToolCall(name, args, { id })], { stopReason: 'toolUse' })
const say = (t) => fx.fauxAssistantMessage([fx.fauxText(t)])
async function chat(prompt, { approve = false } = {}) {
  const events = [],
    asked = []
  await H.runAgent({
    req: {
      runId: `chat-${Math.random().toString(36).slice(2)}`,
      prompt,
      settings,
      authority: createRunAuthority({ source: 'ui', attended: true }),
    },
    emit: (e) => events.push(e),
    ctrl: {},
    hostCall: async (_c, p) => {
      asked.push(p.text)
      return approve
    },
  })
  return {
    events,
    asked,
    ends: events.filter((e) => e.kind === 'tool_end'),
    starts: events.filter((e) => e.kind === 'tool_start'),
  }
}

test("a stdio MCP server connects, its tools become the agent's, and an untrusted call asks first", async () => {
  await H.getAgent()
  await mcp.saveServer({ name: 'Echo', transport: 'stdio', command: process.execPath, args: [ECHO] })
  const s = mcp.mcpStatus().find((x) => x.id === 'echo')
  expect(s.status).toBe('connected')
  expect(s.tools.map((t) => t.agentName)).toEqual(['mcp_echo_echo', 'mcp_echo_add'])
  faux.setResponses([
    call(
      'routine_run',
      { code: "return [await zod.mcp.echo.echo({ text: 'hi' }), await zod.mcp.echo.add({ a: 2, b: 3 })]" },
      'c1',
    ),
    say('ok'),
  ])
  const r = await chat('echo hi and add', { approve: true })
  expect(r.asked.length).toBe(1) // echo asks; add is read-only
  expect(r.asked[0]).toMatch(/echo on the connector "Echo"/)
  expect(r.ends.map((e) => e.patch.status)).toEqual(['success', 'success', 'success']) // two MCP calls (a row each, as they run), then the script
})

test('a trusted server is not asked; a denied call is not run', async () => {
  faux.setResponses([call('routine_run', { code: "return await zod.mcp.echo.echo({ text: 'no' })" }, 'c1'), say('ok')])
  const denied = await chat('echo no', { approve: false })
  expect(denied.ends[0].patch.status).toBe('error')
  mcp.updateFlags('echo', { trust: true })
  faux.setResponses([call('routine_run', { code: "return await zod.mcp.echo.echo({ text: 'yes' })" }, 'c1'), say('ok')])
  const r = await chat('echo yes')
  expect(r.asked).toEqual([])
  expect(r.ends[0].patch.status).toBe('success')
})

test('a Streamable HTTP server keeps its session; a Claude Desktop block imports', async () => {
  const list = mcp.parseImport({
    mcpServers: {
      Weather: { type: 'http', url: `http://127.0.0.1:${http.port}/mcp` },
      Files: { command: 'npx', args: ['-y', 'x'] },
    },
  })
  expect(list.map((c) => c.transport)).toEqual(['http', 'stdio'])
  await mcp.saveServer(list[0])
  expect(mcp.mcpStatus().find((x) => x.id === 'weather').status).toBe('connected')
  mcp.updateFlags('weather', { trust: true })
  faux.setResponses([
    call('routine_run', { code: "return await zod.mcp.weather.weather({ city: 'Oslo' })" }, 'c1'),
    say('ok'),
  ])
  const r = await chat('weather in oslo')
  expect(r.ends[0].patch.result).toMatch(/Sunny in Oslo/)
  mcp.removeServer('weather')
  expect(mcp.mcpStatus().some((x) => x.id === 'weather')).toBe(false)
})

test('a server that will not start reports why', async () => {
  await mcp.saveServer({ name: 'Broken', command: join(dir, 'no-such-program') })
  const s = mcp.mcpStatus().find((x) => x.id === 'broken')
  expect(s.status).toBe('error')
  expect(s.error).toMatch(/could not start|ENOENT|stopped/)
})

test('the agent has no skill tools', async () => {
  faux.setResponses([call('tool_search', { query: 'skill use save', limit: 30 }, 's0'), say('ok')])
  const r = await chat('is there a skill tool', { approve: true })
  expect(JSON.stringify(r)).not.toMatch(/skill_(use|save|list|file)/)
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['ZOD_FILES_DIR', was.ZOD_FILES_DIR],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
