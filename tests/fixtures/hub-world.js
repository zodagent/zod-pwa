// The shared world of the hub tests: an in-process daemon (port 8785) and a model provider, with fetch routed to them by address.
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

export const PROVIDER = 'https://p.test/v1'
export const daemonTools = () => [
  { name: 'browser_tabs', description: 'tabs', inputSchema: { type: 'object', properties: {} } },
  { name: 'shell_run', description: 'run', inputSchema: { type: 'object', properties: { command: { type: 'string' } } } },
  { name: 'shell_list', description: 'list', inputSchema: { type: 'object', properties: {} } },
  { name: 'zod_status', description: 'status', inputSchema: { type: 'object', properties: {} } },
  { name: 'chat_manage', description: 'chat', inputSchema: { type: 'object', properties: { op: { type: 'string' }, id: { type: 'string' }, title: { type: 'string' } }, required: ['op'] } },
  { name: 'memory_remember', description: 'remember', inputSchema: { type: 'object', properties: { name: { type: 'string' }, note: { type: 'string' } }, required: ['name', 'note'] } },
  { name: 'memory_recall', description: 'recall', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'chats_search', description: 'search', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
  { name: 'plan_update', description: 'plan', inputSchema: { type: 'object', properties: { title: { type: 'string' }, steps: { type: 'array' } } } },
  { name: 'theme_make', description: 'theme', inputSchema: { type: 'object', properties: { phrase: { type: 'string' } } } },
]
export const daemonFetch = (tools, url, body = {}) => {
  const u = String(url)
  if (!u.includes('127.0.0.1:8785')) return null
  const p = new URL(u).pathname
  if (p === '/mcp') return Response.json({ jsonrpc: '2.0', id: 1, result: body.method === 'tools/list' ? { tools } : { content: [{ type: 'text', text: body.params?.name === 'browser_tabs' ? '[{"id":1,"title":"Zod"}]' : body.params?.name === 'zod_status' ? '{"ok":true}' : 'ok' }] } })
  if (p === '/api/browser/hello') return Response.json({ ok: true, app: 'zod-bridge', daemon: true, version: '0.6.0' })
  if (p === '/api/daemon/status') return Response.json({ ok: true, version: '0.6.0', port: 8785, paused: false, extension: { connected: true, version: '1.17.0' } })
  if (p === '/api/daemon/connectors') return Response.json({ ok: true, servers: [], catalog: [] })
  return Response.json({ ok: true })
}
export const sse = (parts) =>
  new Response(
    new ReadableStream({
      start(c) {
        const enc = new TextEncoder()
        for (const p of parts) c.enqueue(enc.encode(`data: ${typeof p === 'string' ? p : JSON.stringify(p)}\n\n`))
        c.close()
      },
    }),
    { status: 200 },
  )
export const say = (t) => ({ choices: [{ delta: { content: t } }] })
export const callTool = (id, name, args) => ({
  choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }],
})

/** An in-process daemon on port 8785 (and a model provider): fetch is routed to them by address. */
export function world({ turns = [], paired = true, decide = null, savedPort = 8785 } = {}) {
  const daemon = {
    calls: [],
    saved: [],
    removed: [],
    enabled: {},
    token: 'tok-tok-tok-tok-tok-tok-tok-tok',
    code: 'ABCD1234',
    tasks: {},
  }
  const provider = { bodies: [], decisions: [] }
  const tools = [
    { name: 'browser_tabs', description: 'tabs', inputSchema: { type: 'object', properties: {} } },
    {
      name: 'shell_run',
      description: 'run',
      inputSchema: { type: 'object', properties: { command: { type: 'string' } } },
    },
    {
      name: 'browser_open',
      description: 'open',
      inputSchema: { type: 'object', properties: { url: { type: 'string' } } },
    },
    { name: 'shell_list', description: 'list', inputSchema: { type: 'object', properties: {} } },
    {
      name: 'shell_stop',
      description: 'stop',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
    },
    { name: 'zod_status', description: 'status', inputSchema: { type: 'object', properties: {} } },
    { name: 'chat_manage', description: 'chat', inputSchema: { type: 'object', properties: { op: { type: 'string' }, id: { type: 'string' }, title: { type: 'string' } }, required: ['op'] } },
    { name: 'memory_remember', description: 'remember', inputSchema: { type: 'object', properties: { name: { type: 'string' }, note: { type: 'string' } }, required: ['name', 'note'] } },
    { name: 'memory_recall', description: 'recall', inputSchema: { type: 'object', properties: { query: { type: 'string' } } } },
  { name: 'chats_search', description: 'search', inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
    { name: 'plan_update', description: 'plan', inputSchema: { type: 'object', properties: { title: { type: 'string' }, steps: { type: 'array' } } } },
    { name: 'theme_make', description: 'theme', inputSchema: { type: 'object', properties: { phrase: { type: 'string' } } } },
    { name: 'notifications_manage', description: 'notifications', inputSchema: { type: 'object', properties: { op: { type: 'string' } }, required: ['op'] } },
  ]
  const text = (t) => Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: t }] } })
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    const body = init.body ? JSON.parse(init.body) : {}
    if (u.origin === 'https://p.test') {
      if (u.pathname.endsWith('/decisions') && decide) {
        provider.decisions.push(body)
        return Response.json({ answers: decide(body, provider.decisions.length) })
      }
      if (u.pathname.endsWith('/chat/completions')) {
        provider.bodies.push(body)
        const turn = turns.shift()
        if (!turn) return sse([say('done'), '[DONE]'])
        return turn instanceof Response ? turn : sse([...turn, '[DONE]'])
      }
      return Response.json({ choices: [{ message: { content: '{}' } }] })
    }
    if (u.origin !== 'http://127.0.0.1:8785') throw new TypeError('Failed to fetch')
    if (u.pathname === '/api/browser/hello')
      return Response.json({ ok: true, app: 'zod-bridge', daemon: true, version: '0.6.0' })
    if (u.pathname === '/api/pair') {
      return body.code === daemon.code
        ? Response.json({ ok: true, token: daemon.token })
        : Response.json({ ok: false, error: 'wrong or expired code' }, { status: 403 })
    }
    if (init.headers?.authorization !== `Bearer ${daemon.token}`) return Response.json({ ok: false }, { status: 401 })
    if (u.pathname === '/api/daemon/status')
      return Response.json({
        ok: true,
        version: '0.6.0',
        port: 8785,
        paused: false,
        extension: { connected: true, version: '1.17.0' },
      })
    if (u.pathname === '/api/daemon/connectors')
      return Response.json({
        ok: true,
        servers: daemon.connected
          ? [{ id: 'memory', name: 'Memory', status: 'connected', tools: [{ name: 'create' }] }]
          : [],
        catalog: [
          {
            id: 'memory',
            name: 'Memory',
            cat: 'Productivity',
            desc: 'x',
            transport: 'stdio',
            added: !!daemon.connected,
          },
        ],
      })
    if (u.pathname === '/api/daemon/connectors/connect') {
      daemon.connected = body.id
      return Response.json({ ok: true })
    }
    if (u.pathname === '/api/daemon/pause') return Response.json({ ok: true, paused: true })
    if (u.pathname === '/api/daemon/tasks/save') {
      daemon.saved.push(body)
      daemon.tasks[body.name] = body
      return Response.json({ ok: true })
    }
    if (u.pathname === '/api/daemon/tasks/set') {
      daemon.enabled[body.name] = body.enabled
      return Response.json({ ok: true })
    }
    if (u.pathname === '/api/daemon/tasks/remove')
      return void daemon.removed.push(body.name) || Response.json({ ok: true })
    if (u.pathname === '/api/daemon/tasks/run') return Response.json({ ok: true, status: 'ok', output: '3\n', ms: 12 })
    if (u.pathname === '/api/daemon/tasks/log')
      return Response.json({
        ok: true,
        last: '# 2026-12-23T09:00:00Z schedule ok 5ms\n\nhello from schedule\n',
        runs: [{ trigger: 'schedule', status: 'ok', started: '2026-12-23T09:00:00Z', ms: 5 }],
      })
    if (u.pathname === '/mcp') {
      if (body.method === 'tools/list') return Response.json({ jsonrpc: '2.0', id: 1, result: { tools } })
      daemon.calls.push([body.params.name, body.params.arguments])
      if (body.params.name === 'shell_list')
        return text(JSON.stringify({ commands: [{ id: 'abc', command: 'sleep 9', pid: 42, running: true }] }))
      if (body.params.name === 'browser_tabs' && daemon.noChrome)
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: 'Chrome is not connected.' }], isError: true },
        })
      if (body.params.name === 'shell_run')
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: 'no such file' }], isError: true },
        })
      return text(body.params.name === 'browser_tabs' ? '[{"id":1,"title":"Zod"}]' : 'ok')
    }
    return new Response('', { status: 404 })
  }
  const secrets = paired ? { daemon: JSON.stringify({ port: savedPort, token: daemon.token }) } : {}
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    secrets,
    fetchImpl,
    version: '1',
    build: 'b',
  })
  const events = []
  hub.sockets.add({ deliver: (d) => events.push(JSON.parse(d)) })
  return { hub, daemon, provider, events, secrets }
}
export const post = (hub, path, body) => hub.handle('POST', path, '', JSON.stringify(body))
export const link = (hub) =>
  post(hub, '/api/state', { settings: { llmBaseUrl: PROVIDER, llmModel: 'm1', llmApiKey: 'k-key-key-key-key' } })
export const done = async (hub) => {
  for (let i = 0; i < 200 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
}
export const kinds = (events) => events.map((e) => e.event.kind)
export const waitFor = async (fn) => {
  for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 10))
}

