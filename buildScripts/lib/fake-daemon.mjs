// A stand-in for the Zod daemon, for the checks that open the built page in a real Chrome (check-boot, check-screens). The page has no hub of its own any more: it talks to the hub the
// daemon runs. This serves just what the page asks of a daemon (hello, pairing, status, the hub's call and event routes, an empty tool list) and puts the REAL hub (hub-host/host.js)
// behind it, on a temp folder, so a screen check exercises the same path as a person's. No network, no model.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHubHost } from '../../src/client/runtime/hub-host/host.js'

const ADMIN = 'fake-admin-token-fake-admin-token-0001'

/** A server-sent stream: the hub's events (or just an open stream, for the daemon's own). */
function stream(host, hubEvents, headers) {
  let stop = () => {}
  const body = new ReadableStream({
    start(c) {
      const enc = new TextEncoder()
      c.enqueue(enc.encode(': open\n\n'))
      if (!hubEvents) return
      stop = host.listen((t) => {
        try {
          c.enqueue(enc.encode(`data: ${t}\n\n`))
        } catch {
          stop()
        }
      })
    },
    cancel: () => stop(),
  })
  return new Response(body, {
    headers: { ...headers, 'content-type': 'text/event-stream', 'cache-control': 'no-store' },
  })
}

// what a daemon with relays (API level 5) answers, as its API says it: one relay of each state
const app = (id, name, status, kind = 'app') => ({ id, name, kind, ...(kind === 'app' ? { status } : {}) })
const ago = (min) => new Date(Date.now() - min * 60000).toISOString()
const relay = (id, title, what, o = {}) => ({
  id,
  title,
  what,
  when: 'daily 08:00',
  schedule: { mode: 'daily', days: [], time: '08:00' },
  nextRun: ago(-180),
  on: true,
  apps: [],
  last: { status: 'ok', startedAt: ago(125), finishedAt: ago(124), result: '"3 new issues, sent to you"' },
  state: 'ok',
  problem: '',
  ...o,
})
const RELAYS = [
  relay('issues-mail', 'Issues to email', 'Send me the new GitHub issues every morning', {
    apps: [app('github', 'GitHub', 'connected'), app('gmail', 'Gmail', '', 'builtin')],
  }),
  relay('notion-notes', 'Meeting notes to Notion', 'File the meeting notes from Slack in Notion', {
    apps: [app('slack', 'Slack', 'connected'), app('notion', 'Notion', 'disconnected')],
    state: 'needs_app',
    problem: 'Notion needs reconnecting',
  }),
  relay(
    'price-watch',
    'Price watch',
    'Tell me when a competitor changes a price on their website, with the old and the new price',
    {
      apps: [app('web', 'Web', '', 'builtin')],
      last: { status: 'error', startedAt: ago(20), finishedAt: ago(20), result: 'page timed out' },
      state: 'failing',
      problem: 'The last run failed: page timed out',
    },
  ),
  relay('tidy', 'Tidy downloads', 'Sort the Downloads folder', { on: false, nextRun: '', last: null, state: 'new' }),
]
const tool = (name) => ({ name, description: name })
const APPS = [
  {
    ...app('github', 'GitHub', 'connected'),
    error: '',
    tools: [tool('list_issues'), tool('create_issue')],
    relays: ['issues-mail'],
  },
  { ...app('slack', 'Slack', 'connected'), error: '', tools: [tool('read_channel')], relays: ['notion-notes'] },
  { ...app('notion', 'Notion', 'disconnected'), error: '', tools: [], relays: ['notion-notes'] },
  { ...app('stripe', 'Stripe', 'failed'), error: 'the key was refused', tools: [], relays: [] },
]
const SOURCE = `// daily 08:00 — Send me the new GitHub issues every morning
async () => {
  const issues = await zod.call('github__list_issues', { state: 'open' })
  await zod.gmail.send({ subject: 'New issues', body: JSON.stringify(issues) })
  return issues.length + ' new issues, sent to you'
}`
function relayRoutes(path, body) {
  const find = (id) => RELAYS.find((r) => r.id === id)
  if (path === '/api/relays') {
    const on = RELAYS.filter((r) => r.on)
    const attention = on.filter((r) => !['ok', 'new'].includes(r.state)).length
    const connected = APPS.filter((a) => a.status === 'connected').length
    const counts = { relays: RELAYS.length, on: on.length, attention, apps: APPS.length, connected }
    return { ok: true, relays: RELAYS, apps: APPS, catalog: [], counts, runtime: { installed: true } }
  }
  if (path === '/api/relays/op') {
    const b = JSON.parse(body || '{}')
    const r = find(b.id)
    if (!r) return { ok: false, error: 'no such relay' }
    if (b.op === 'set') r.on = b.on
    return { ok: true, relay: r, ...(b.op === 'run' ? { result: 'done' } : {}) }
  }
  const r = find(path.split('/').pop())
  if (!r) return null
  const runs = r.last
    ? [
        { id: '1', ...r.last },
        { id: '2', status: 'ok', startedAt: ago(1565), finishedAt: ago(1564), result: 'null' },
      ]
    : []
  return { ok: true, relay: r, source: SOURCE, runs }
}

const STATUS = (port, apiLevel) => ({
  ok: true,
  version: '0.9.14',
  apiLevel,
  port,
  paused: false,
  os: 'linux',
  arch: 'amd64',
  extension: { connected: true, version: '1.19.7' },
  access: { browser: true, files: true, shell: true, pairing: true },
})

export function startFakeDaemon({ port: want = 0, apiLevel = 4 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'zod-fake-daemon-'))
  const tokens = new Set()
  const code = 'FAKE0001'
  let port = 0
  // a chat model and a decision model are linked (the setup screen asks for them, and nothing on it can be put off)
  mkdirSync(join(dir, 'hub'), { recursive: true })
  writeFileSync(join(dir, 'hub', 'secrets.json'), JSON.stringify({ llmApiKey: 'check-key' }))
  const host = createHubHost({
    dir: join(dir, 'hub', 'files'),
    secretsFile: join(dir, 'hub', 'secrets.json'),
    daemon: { url: '', token: ADMIN }, // no daemon tools: the hub's tool list is empty
    version: 'check',
  })
  void host.call({
    caller: { kind: 'owner' },
    method: 'POST',
    path: '/api/settings/patch',
    body: JSON.stringify({
      patch: {
        llmBaseUrl: 'http://127.0.0.1:9/v1',
        llmModel: 'check-model',
        decisionBaseUrl: 'http://127.0.0.1:9/v1',
        decisionModel: 'check-decision',
      },
    }),
  })
  const pairing = async (req, json) => {
    const b = await req.json().catch(() => ({}))
    if (b.code !== code) return json({ ok: false, error: 'wrong or expired code' }, 403)
    const token = [...crypto.getRandomValues(new Uint8Array(24))].map((x) => x.toString(16).padStart(2, '0')).join('')
    tokens.add(token)
    return json({ ok: true, token })
  }
  const hubCall = async (req, paired, json) => {
    if (!paired) return json({ ok: false, error: 'a paired browser only' }, 403)
    const c = await req.json()
    if (apiLevel >= 5 && c.path.startsWith('/api/relays')) {
      const j = relayRoutes(c.path, c.body)
      return json({ ok: true, status: j ? 200 : 404, json: j ?? { ok: false, error: 'no such relay' } })
    }
    const r = await host.call({ caller: { kind: 'owner' }, ...c })
    return json({ ok: true, status: r.status, json: r.json ?? null, text: r.text ?? null, dataUrl: r.dataUrl })
  }
  const mcp = async (req, json) => {
    const m = await req.json().catch(() => ({}))
    const result =
      m.method === 'tools/list' ? { tools: [] } : { content: [{ type: 'text', text: 'no such tool' }], isError: true }
    return json({ jsonrpc: '2.0', id: m.id ?? 1, result })
  }
  const cors = (req) => ({
    'access-control-allow-origin': req.headers.get('origin') || '*',
    'access-control-allow-headers': 'authorization, content-type, mcp-session-id, last-event-id',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-private-network': 'true',
    vary: 'Origin',
  })
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: want,
    idleTimeout: 0,
    async fetch(req) {
      const h = cors(req)
      const json = (body, status = 200) => Response.json(body, { status, headers: h })
      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h })
      const url = new URL(req.url)
      const p = url.pathname
      if (p === '/api/browser/hello')
        return json({
          ok: true,
          app: 'zod-bridge',
          daemon: true,
          version: '0.9.14',
          apiLevel,
          password: false,
          os: 'linux',
          arch: 'amd64',
        })
      if (p === '/api/pair' && req.method === 'POST') return pairing(req, json)
      const bearer = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
      if (!tokens.has(bearer) && bearer !== ADMIN) return json({ ok: false }, 401)
      const fixed = {
        '/api/daemon/status': STATUS(port, apiLevel),
        '/api/daemon/hubhost': { ok: true, hub: { running: true } },
      }[p]
      if (fixed) return json(fixed)
      if (p === '/api/daemon/hubhost/call' && req.method === 'POST') return hubCall(req, tokens.has(bearer), json)
      if (p.endsWith('/events')) return stream(host, p.includes('hubhost'), h)
      if (p === '/mcp') return mcp(req, json)
      return json({ ok: false, error: 'not here' }, 404)
    },
  })
  port = server.port
  return {
    port,
    dir, // (the stand-in's folder: a check may put a chat file in it)
    code,
    /** The fragment that logs a page in. */
    hash: `#code=${code}&daemon=${port}`,
    close: () => {
      host.close()
      server.stop(true)
      rmSync(dir, { recursive: true, force: true })
    },
  }
}
