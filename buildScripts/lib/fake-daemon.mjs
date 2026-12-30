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

const STATUS = (port) => ({
  ok: true,
  version: '0.9.14',
  apiLevel: 4,
  port,
  paused: false,
  os: 'linux',
  arch: 'amd64',
  extension: { connected: true, version: '1.19.7' },
  access: { browser: true, files: true, shell: true, pairing: true },
})

export function startFakeDaemon({ port: want = 0 } = {}) {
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
    const r = await host.call({ caller: { kind: 'owner' }, ...(await req.json()) })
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
          apiLevel: 4,
          password: false,
          os: 'linux',
          arch: 'amd64',
        })
      if (p === '/api/pair' && req.method === 'POST') return pairing(req, json)
      const bearer = (req.headers.get('authorization') || '').replace(/^Bearer /, '')
      if (!tokens.has(bearer) && bearer !== ADMIN) return json({ ok: false }, 401)
      const fixed = { '/api/daemon/status': STATUS(port), '/api/daemon/hubhost': { ok: true, hub: { running: true } } }[
        p
      ]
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
