import { describe, expect, test } from 'bun:test'
import { connectDaemonHub, forgetProbes } from '../../src/client/runtime/browser-hub/daemon-hub.js'

const enc = new TextEncoder()
const TOKEN = 'browser-token-browser-token-browser-token'

/** A daemon that answers the hub routes (and whose hub is up or not), and streams one event. */
function daemon({ running = true, events = [] } = {}) {
  forgetProbes()
  const seen = []
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    seen.push({ path: u.pathname, auth: init.headers?.authorization, body: init.body ? JSON.parse(init.body) : null })
    if (u.pathname === '/api/browser/hello') return Response.json({ daemon: true, apiLevel: 4 })
    if (init.headers?.authorization !== `Bearer ${TOKEN}`) return Response.json({ ok: false }, { status: 401 })
    if (u.pathname === '/api/daemon/hubhost') return Response.json({ ok: true, hub: { running } })
    if (u.pathname === '/api/daemon/hubhost/events') {
      return new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(enc.encode(': open\n\n'))
            for (const e of events) c.enqueue(enc.encode(`data: ${JSON.stringify(e)}\n\n`))
          },
        }),
      )
    }
    if (u.pathname === '/api/daemon/hubhost/call') {
      const b = JSON.parse(init.body)
      if (b.path === '/flow/zod/chats')
        return Response.json({ ok: true, status: 200, json: { ok: true, chats: [] }, text: null })
      if (b.path === '/api/files/a.txt') return Response.json({ ok: true, status: 200, json: null, text: 'hello' })
      return Response.json({ ok: true, status: 404, json: { ok: false } })
    }
    return new Response('', { status: 404 })
  }
  return { fetchImpl, seen }
}
const store = (v) => {
  const m = { daemon: v }
  return { get: (k) => m[k] || '', set: (k, x) => (m[k] = x) }
}
const paired = () => store(JSON.stringify({ port: 8785, token: TOKEN }))

describe('the page uses the hub the daemon runs', () => {
  test('no pairing, or a daemon whose hub is not up: null, so the page keeps its own hub', async () => {
    expect(await connectDaemonHub({ store: store(''), fetchImpl: daemon().fetchImpl })).toBeNull()
    expect(await connectDaemonHub({ store: paired(), fetchImpl: daemon({ running: false }).fetchImpl })).toBeNull()
    expect(
      await connectDaemonHub({
        store: paired(),
        fetchImpl: async () => Promise.reject(new TypeError('Failed to fetch')),
      }),
    ).toBeNull()
  })

  test('requests go to the daemon with the browser token and come back as a hub answers; events arrive on the sockets', async () => {
    const d = daemon({ events: [{ type: 'chat', runId: 'r1', event: { kind: 'token', text: 'hi' } }] })
    const stop = new AbortController()
    const hub = await connectDaemonHub({ store: paired(), fetchImpl: d.fetchImpl, signal: stop.signal })
    const got = []
    hub.sockets.add({ deliver: (t) => got.push(JSON.parse(t)) })
    const chats = await hub.handle('POST', '/flow/zod/chats', '', '{"op":"list"}')
    expect(chats).toEqual({ status: 200, json: { ok: true, chats: [] } })
    expect(await hub.handle('GET', '/api/files/a.txt')).toEqual({ status: 200, text: 'hello' })
    expect((await hub.handle('GET', '/nope')).status).toBe(404)
    const call = d.seen.find((s) => s.path === '/api/daemon/hubhost/call')
    expect(call).toMatchObject({
      auth: `Bearer ${TOKEN}`,
      body: { method: 'POST', path: '/flow/zod/chats', body: '{"op":"list"}' },
    })
    for (let i = 0; i < 50 && !got.length; i++) await new Promise((r) => setTimeout(r, 10))
    expect(got[0].event.text).toBe('hi')
    stop.abort()
  })

  test("pairing and unpairing are the page's own: the hub never sees the browser token", async () => {
    const d = daemon()
    const s = paired()
    const stop = new AbortController()
    const hub = await connectDaemonHub({ store: s, fetchImpl: d.fetchImpl, signal: stop.signal })
    expect((await hub.handle('POST', '/api/daemon/unlink', '', '{}')).json.ok).toBe(true)
    expect(s.get('daemon')).toBe('')
    expect(d.seen.some((x) => x.path === '/api/daemon/hubhost/call' && /pair|unlink/.test(x.body?.path || ''))).toBe(
      false,
    )
    stop.abort()
  })

  test('a daemon that no longer accepts this browser is forgotten', async () => {
    const s = store(JSON.stringify({ port: 8785, token: TOKEN }))
    const d = daemon()
    const stop = new AbortController()
    const hub = await connectDaemonHub({ store: s, fetchImpl: d.fetchImpl, signal: stop.signal })
    const bad = await connectDaemonHub({
      store: s,
      signal: stop.signal,
      fetchImpl: async (u, i) =>
        String(u).endsWith('/hubhost') ? d.fetchImpl(u, i) : Response.json({ ok: false }, { status: 403 }),
    })
    expect((await bad.handle('GET', '/api/x')).status).toBe(403)
    expect(s.get('daemon')).toBe('')
    expect(hub).toBeTruthy()
    stop.abort()
  })
})

describe('the lobby: what the page has with no daemon hub', () => {
  test("answers the daemon setup, the page's own update check, and says the daemon is needed for anything else", async () => {
    const { lobbyHub } = await import('../../src/client/runtime/browser-hub/daemon-hub.js')
    const fetchImpl = async (u) => {
      if (String(u).includes('/api/browser/hello')) return Response.json({ daemon: true, version: '1', apiLevel: 3 })
      if (String(u).startsWith('version.json')) return Response.json({ version: '9', build: 'newer' })
      throw new TypeError('Failed to fetch')
    }
    const hub = lobbyHub({
      store: store(''),
      fetchImpl,
      page: { version: '1', build: 'old', versionUrl: 'version.json' },
    })
    const st = await hub.handle('GET', '/api/daemon')
    expect(st.status).toBe(200)
    expect(st.json.paired).toBe(false)
    const chats = await hub.handle('GET', '/flow/zod/chats')
    expect(chats.status).toBe(503)
    expect(chats.json.needsDaemon).toBe(true)
    expect((await hub.handle('POST', '/api/chat', '', '{}')).status).toBe(503)
    expect((await hub.handle('GET', '/api/updater/check')).json.state).toBe('available')
  })

  test("the page says where it is loaded from, so the hub can read the site's own files", async () => {
    const d = daemon()
    const hub = await connectDaemonHub({
      store: paired(),
      fetchImpl: d.fetchImpl,
      page: { base: 'https://zodagent.github.io/zod-pwa/' },
    })
    await hub.handle('GET', '/api/wallpaper/library')
    expect(d.seen.find((s) => s.path === '/api/daemon/hubhost/call').body.site).toBe(
      'https://zodagent.github.io/zod-pwa/',
    )
  })
})

describe('the window follows the daemon', () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  async function open() {
    const d = daemon()
    const hub = await connectDaemonHub({ store: paired(), fetchImpl: d.fetchImpl })
    const got = []
    hub.sockets.add({ deliver: (t) => got.push(JSON.parse(t).event) })
    return { hub, got }
  }

  test('a file changed in the daemon (an MCP run, another window) is one refresh, with the chat list read again', async () => {
    const { hub, got } = await open()
    hub.daemonEvent('store', { op: 'put', path: 'chats/agent-1.md' })
    hub.daemonEvent('store', { op: 'put', path: 'journal/agent-1.md' })
    hub.daemonEvent('store', { op: 'put', path: 'chats/agent-1.md' })
    await wait(500)
    expect(got.filter((e) => e.kind === 'state_patch')).toHaveLength(1)
    expect(got.find((e) => e.kind === 'state_patch').patch.files.sort()).toEqual([
      'chats/agent-1.md',
      'journal/agent-1.md',
    ])
    expect(got.filter((e) => e.action === 'refresh_chats')).toHaveLength(1)
    hub.stop()
  })

  test('the stream coming back reads everything again; a session appearing or a call finishing refreshes the chat list; settings alone leave it', async () => {
    const { hub, got } = await open()
    hub.daemonEvent('open')
    await wait(500)
    expect(got.find((e) => e.kind === 'state_patch').patch.files).toBe(true)
    got.length = 0
    hub.daemonEvent('activity', { tool: 'fs_read' })
    await wait(500)
    expect(got.map((e) => e.action || e.kind)).toEqual(['state_patch', 'refresh_chats'])
    got.length = 0
    hub.daemonEvent('store', { op: 'put', path: 'workspace/settings.json' })
    await wait(500)
    expect(got.map((e) => e.action || e.kind)).toEqual(['state_patch'])
    hub.stop()
  })

  test('an older daemon, or one still starting its hub, is said in the words that fit', async () => {
    const { lobbyHub } = await import('../../src/client/runtime/browser-hub/daemon-hub.js')
    const fetchImpl = async (u) =>
      String(u).endsWith('/hubhost') ? new Response('', { status: 404 }) : Response.json({})
    const { forgetProbes } = await import('../../src/client/runtime/browser-hub/daemon-hub.js')
    forgetProbes()
    const hub = lobbyHub({ store: paired(), fetchImpl })
    const r = await hub.handle('GET', '/flow/zod/chats')
    expect(r.status).toBe(503)
    expect(r.json.hub).toBe('old')
    expect(r.json.error).toContain('zod-daemon update')
  })
})

describe('what the page asks of the daemon itself works with no hub up (the password, the extension, the activity feed)', () => {
  test("the daemon's own routes go on with this browser's token, field by field; the hub's do not", async () => {
    const { lobbyHub } = await import('../../src/client/runtime/browser-hub/daemon-hub.js')
    const seen = []
    const fetchImpl = async (u, i = {}) => {
      const x = new URL(String(u))
      seen.push({
        path: x.pathname + x.search,
        auth: i.headers?.authorization,
        body: i.body ? JSON.parse(i.body) : null,
      })
      return Response.json({ ok: true })
    }
    const hub = lobbyHub({ store: paired(), fetchImpl })
    expect(
      (
        await hub.handle(
          'POST',
          '/api/daemon/password',
          '',
          JSON.stringify({ password: 'a-long-password-1', current: '', evil: 1 }),
        )
      ).status,
    ).toBe(200)
    expect(seen.at(-1)).toEqual({
      path: '/api/daemon/password',
      auth: `Bearer ${TOKEN}`,
      body: { password: 'a-long-password-1', current: '' },
    })
    await hub.handle('GET', '/api/daemon/activity', '?since=3')
    expect(seen.at(-1).path).toBe('/api/daemon/activity?since=3')
    await hub.handle('POST', '/api/daemon/extension/install', '', '{}')
    expect(seen.at(-1).path).toBe('/api/daemon/extension/install')
    const n = seen.filter((x) => !x.path.endsWith('/hubhost')).length // (a 503 also looks at how the hub stands, to say why)
    expect((await hub.handle('POST', '/api/daemon/hub/put', '', '{}')).status).toBe(503) // the store is the hub's: not for a page with no hub
    expect((await hub.handle('POST', '/api/daemon/shell', '', '{}')).status).toBe(503) // not on the list
    expect(seen.filter((x) => !x.path.endsWith('/hubhost')).length).toBe(n)
  })
})

describe("the daemon's hub: how it stands", () => {
  test('an older daemon is known from its hello (no call to a route it lacks), one that is up but still starting its hub is "starting"', async () => {
    const { probeHub, forgetProbes } = await import('../../src/client/runtime/browser-hub/daemon-hub.js')
    const at = { base: 'http://127.0.0.1:8781', token: TOKEN }
    const daemonAt = (level, hubhost) => async (u) => {
      if (String(u).endsWith('/hello')) return Response.json({ daemon: true, apiLevel: level })
      return hubhost(u)
    }
    const calls = []
    forgetProbes()
    const old = daemonAt(3, (u) => {
      calls.push(String(u))
      return Promise.reject(new TypeError('Failed to fetch'))
    })
    expect(await probeHub(at, old)).toBe('old')
    expect(calls).toEqual([]) // the hub route was never asked of it: no blocked request in the console
    forgetProbes()
    expect(
      await probeHub(
        at,
        daemonAt(4, async () => Response.json({ ok: true, hub: { running: false } })),
      ),
    ).toBe('starting')
    forgetProbes()
    expect(
      await probeHub(
        at,
        daemonAt(4, async () => Response.json({ ok: true, hub: { running: true } })),
      ),
    ).toBe('running')
    forgetProbes()
    expect(
      await probeHub(
        at,
        daemonAt(4, async () => new Response('', { status: 404 })),
      ),
    ).toBe('old')
    forgetProbes()
    expect(await probeHub(at, async () => Promise.reject(new TypeError('Failed to fetch')))).toBe('down')
    forgetProbes()
    expect(await probeHub(null, old)).toBe('')
  })

  test('the answer is kept for a moment, so a page that asks again and again asks the daemon once', async () => {
    const { probeHub, forgetProbes } = await import('../../src/client/runtime/browser-hub/daemon-hub.js')
    forgetProbes()
    let n = 0
    const f = async () => {
      n++
      return Response.json({ daemon: true, apiLevel: 3 })
    }
    const at = { base: 'http://127.0.0.1:8799', token: TOKEN }
    await Promise.all([probeHub(at, f), probeHub(at, f)])
    await probeHub(at, f)
    expect(n).toBeLessThanOrEqual(2)
  })
})

test('no key handler of the setup panel returns false (a handler that returns false cancels the key, and nothing can be typed)', async () => {
  const src = await Bun.file(new URL('../../src/client/three/gatePanel.js', import.meta.url)).text()
  expect(src).not.toMatch(/onkeydown = \(e\) => e\.key ===/)
})
