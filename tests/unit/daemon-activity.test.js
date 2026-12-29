import { describe, expect, test } from 'bun:test'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import {
  agoText,
  clipTo,
  clockText,
  createFeed,
  durText,
  feedView,
  feedWords,
  KEEP,
} from '../../src/client/three/canvas/daemonActivity.js'

/** A fake daemon feed and a fake clock: fetch answers { status, ok, json() } for /api/daemon/activity. */
function rig({ status = 200 } = {}) {
  const clock = { t: 1_000_000 }
  const daemon = { seq: 0, items: [], clients: [], status, bad: false, throws: false, urls: [] }
  const changes = []
  const fails = []
  const add = (tool, over = {}) => {
    const it = {
      seq: ++daemon.seq,
      t: clock.t - 100,
      tool,
      client: 'Claude Code',
      session: 's1',
      ok: true,
      ms: 40,
      ...over,
    }
    daemon.items.push(it)
    return it
  }
  const fetchImpl = async (url) => {
    daemon.urls.push(url)
    if (daemon.throws) throw new Error('offline')
    if (daemon.status !== 200) return { status: daemon.status, ok: false, json: async () => ({ ok: false }) }
    if (daemon.bad) return { status: 200, ok: true, json: async () => ({ ok: false }) }
    const since = Number(new URL(url, 'http://x').searchParams.get('since'))
    return {
      status: 200,
      ok: true,
      json: async () => ({
        ok: true,
        seq: daemon.seq,
        now: clock.t,
        items: daemon.items.filter((i) => i.seq > since),
        clients: daemon.clients,
      }),
    }
  }
  const feed = createFeed({
    fetchImpl,
    now: () => clock.t,
    onChange: () => changes.push(clock.t),
    onFail: (it, n) => fails.push([it.tool, n]),
  })
  return { feed, daemon, clock, changes, fails, add }
}

const client = (over = {}) => ({
  id: 'c1',
  name: 'Claude Code',
  version: '2.1',
  since: 1,
  last: 0,
  calls: 0,
  active: false,
  ...over,
})

describe('activity feed', () => {
  test('new calls append (oldest first) and since moves to the newest seq', async () => {
    const r = rig()
    r.add('browser_tabs')
    r.add('shell_run')
    await r.feed.poll()
    expect(r.feed.state.items.map((i) => i.tool)).toEqual(['browser_tabs', 'shell_run'])
    expect(r.feed.state.seq).toBe(2)
    expect(r.daemon.urls[0]).toBe('/api/daemon/activity?since=0&limit=100')
    r.clock.t += 2000
    r.add('fs_read')
    await r.feed.poll()
    expect(r.daemon.urls[1]).toBe('/api/daemon/activity?since=2&limit=100')
    expect(r.feed.state.items.map((i) => i.tool)).toEqual(['browser_tabs', 'shell_run', 'fs_read'])
    expect(r.changes.length).toBe(2)
  })

  test('only the last 50 are kept', async () => {
    const r = rig()
    for (let i = 0; i < 70; i++) r.add(`t${i}`)
    await r.feed.poll()
    expect(r.feed.state.items.length).toBe(KEEP)
    expect(r.feed.state.items.at(-1).tool).toBe('t69')
    expect(r.feed.state.items[0].tool).toBe('t20')
  })

  test('a daemon without the feed (404) is shown as absent, not as an error, and is asked rarely', async () => {
    const r = rig({ status: 404 })
    await r.feed.poll()
    expect(r.feed.state.unsupported).toBe(true)
    expect(r.feed.state.error).toBe('')
    expect(feedView(r.feed.state, r.clock.t).status).toBe('absent')
    expect(feedWords(r.feed.state, r.clock.t)).toContain('none')
    expect(r.feed.due()).toBe(false)
    r.clock.t += 30000
    expect(r.feed.due()).toBe(false)
    r.clock.t += 31000
    expect(r.feed.due()).toBe(true)
    // the daemon is updated: the feed appears
    r.daemon.status = 200
    r.add('shell_run')
    await r.feed.poll()
    expect(r.feed.state.unsupported).toBe(false)
    expect(feedView(r.feed.state, r.clock.t).status).toBe('ok')
  })

  test('an old daemon whose 404 the hub turns into 409 is also shown as absent, not as an error', async () => {
    const r = rig({ status: 409 })
    await r.feed.poll()
    expect(r.feed.state.unsupported).toBe(true)
    expect(r.feed.state.error).toBe('')
    expect(feedView(r.feed.state, r.clock.t).status).toBe('absent')
  })

  test('an answer that fails keeps what was shown, says so, and waits 10 s', async () => {
    const r = rig()
    r.add('shell_run')
    await r.feed.poll()
    r.daemon.throws = true
    r.clock.t += 2000
    await r.feed.poll()
    expect(r.feed.state.items.length).toBe(1)
    expect(r.feed.state.error).toContain('did not answer')
    expect(r.feed.due()).toBe(false)
    r.clock.t += 9000
    expect(r.feed.due()).toBe(false)
    r.clock.t += 1500
    expect(r.feed.due()).toBe(true)
    r.daemon.throws = false
    r.daemon.bad = true
    await r.feed.poll()
    expect(r.feed.state.error).toContain('did not answer')
    r.daemon.bad = false
    r.clock.t += 11000
    await r.feed.poll()
    expect(r.feed.state.error).toBe('')
  })

  test('clients are replaced by id and shown active first', async () => {
    const r = rig()
    r.daemon.clients = [
      client({ id: 'a', name: 'Cursor', version: '', last: r.clock.t - 3_600_000, calls: 4 }),
      client({ id: 'b', name: 'Claude Code', last: r.clock.t - 1000, calls: 1, active: true }),
      client({ id: 'b', name: 'Claude Code', last: r.clock.t - 500, calls: 2, active: true }), // same id twice: the later one stands
    ]
    await r.feed.poll()
    expect(r.feed.state.clients.length).toBe(2)
    const v = feedView(r.feed.state, r.clock.t)
    expect(v.clients.map((c) => c.name)).toEqual(['Claude Code', 'Cursor'])
    expect(v.clients[0].text).toBe('2 calls · active now')
    expect(v.clients[1].text).toBe('4 calls · last seen 1 h ago')
    // calls grow on the next answer
    r.clock.t += 2000
    r.daemon.clients = [client({ id: 'b', name: 'Claude Code', last: r.clock.t, calls: 3, active: true })]
    await r.feed.poll()
    expect(feedView(r.feed.state, r.clock.t).clients.map((c) => `${c.name}:${c.calls}`)).toEqual(['Claude Code:3'])
  })

  test('it asks every 2 s while things change and every 10 s once three answers in a row show nothing new', async () => {
    const r = rig()
    r.add('a')
    await r.feed.poll() // changed
    expect(r.feed.due()).toBe(false)
    r.clock.t += 2000
    expect(r.feed.due()).toBe(true)
    await r.feed.poll() // nothing new (1)
    r.clock.t += 2000
    await r.feed.poll() // (2)
    r.clock.t += 2000
    await r.feed.poll() // (3): slows down
    r.clock.t += 2000
    expect(r.feed.due()).toBe(false)
    r.clock.t += 8000
    expect(r.feed.due()).toBe(true)
    // something happens: back to 2 s
    r.add('b')
    await r.feed.poll()
    r.clock.t += 2000
    expect(r.feed.due()).toBe(true)
  })

  test('a poll that is still running is not asked twice', async () => {
    const r = rig()
    const a = r.feed.poll()
    expect(r.feed.due()).toBe(false)
    await r.feed.poll()
    await a
    expect(r.daemon.urls.length).toBe(1)
  })

  test('the plug pulses while a client called in the last 10 s and stops by itself', async () => {
    const r = rig()
    r.daemon.clients = [client({ last: r.clock.t - 2000, calls: 1, active: true })]
    await r.feed.poll()
    expect(r.feed.state.pulse).toBe(true)
    r.clock.t += 5000
    expect(r.feed.tickPulse()).toBe(false)
    r.clock.t += 6000
    expect(r.feed.tickPulse()).toBe(true) // 13 s since the call
    expect(r.feed.state.pulse).toBe(false)
  })

  test('the daemon clock is used for how long ago, so a skewed computer clock does not matter', async () => {
    const r = rig()
    r.daemon.clients = [client({ last: r.clock.t - 120000, calls: 5 })]
    await r.feed.poll()
    r.feed.state.skew = 0
    const v = feedView(r.feed.state, r.clock.t)
    expect(v.clients[0].text).toBe('5 calls · last seen 2 min ago')
  })

  test('a failed call raises one notification, at most once per 30 s, and never for what was there at the first answer', async () => {
    const r = rig()
    r.add('old_fail', { ok: false, error: 'boom' })
    await r.feed.poll()
    expect(r.fails).toEqual([]) // history
    r.clock.t += 2000
    r.add('shell_run', { ok: false, error: 'exit 1' })
    r.add('fs_read', { ok: false, error: 'no file' })
    await r.feed.poll()
    expect(r.fails).toEqual([['shell_run', 2]])
    r.clock.t += 2000
    r.add('web_fetch', { ok: false, error: 'dns' })
    await r.feed.poll()
    expect(r.fails.length).toBe(1) // inside 30 s: held back
    r.clock.t += 30000
    r.add('browser_open', { ok: false, error: 'x' })
    await r.feed.poll()
    expect(r.fails.at(-1)).toEqual(['browser_open', 1])
    expect(r.fails.length).toBe(2)
  })

  test('a daemon that started again (its counter went back) is read afresh at once', async () => {
    const r = rig()
    r.add('a')
    r.add('b')
    await r.feed.poll()
    expect(r.feed.state.seq).toBe(2)
    r.daemon.seq = 0
    r.daemon.items = []
    r.clock.t += 2000
    await r.feed.poll()
    expect(r.feed.state.items).toEqual([])
    expect(r.feed.state.seq).toBe(0)
    expect(r.feed.due()).toBe(true)
    r.add('fresh')
    await r.feed.poll()
    expect(r.feed.state.items.map((i) => i.tool)).toEqual(['fresh'])
  })

  test('reset forgets everything', async () => {
    const r = rig()
    r.add('a')
    r.daemon.clients = [client({ last: r.clock.t, calls: 1 })]
    await r.feed.poll()
    r.feed.reset()
    expect(r.feed.state.items).toEqual([])
    expect(r.feed.state.clients).toEqual([])
    expect(r.feed.state.loaded).toBe(false)
    expect(r.feed.due()).toBe(true)
  })
})

describe('what the card and the model are told', () => {
  test('the card lists the last 8 calls, newest first, with failures marked', async () => {
    const r = rig()
    for (let i = 0; i < 10; i++) r.add(`t${i}`, i === 9 ? { ok: false, error: 'bad' } : {})
    await r.feed.poll()
    const v = feedView(r.feed.state, r.clock.t)
    expect(v.calls.length).toBe(8)
    expect(v.calls[0]).toMatchObject({ tool: 't9', ok: false, error: 'bad' })
    expect(v.calls[0].text).toBe('t9 · Claude Code · failed · 40 ms')
    expect(v.calls[7].tool).toBe('t2')
    expect(v.calls[0].time).toMatch(/^\d\d:\d\d:\d\d$/)
  })

  test('the words for the model name the clients and the last calls', async () => {
    const r = rig()
    r.daemon.clients = [client({ last: r.clock.t - 1000, calls: 2, active: true })]
    r.add('shell_run')
    r.add('fs_read', { ok: false, error: 'no such file' })
    await r.feed.poll()
    const w = feedWords(r.feed.state, r.clock.t)
    expect(w).toContain('Claude Code 2.1 (2 calls · active now)')
    expect(w).toContain('fs_read · Claude Code · failed')
    expect(w).toContain('no such file')
    expect(w.indexOf('fs_read')).toBeLessThan(w.indexOf('shell_run')) // newest first
  })

  test('no clients and not read yet are said plainly', () => {
    const r = rig()
    expect(feedWords(r.feed.state, r.clock.t)).toContain('not read yet')
    expect(feedView(r.feed.state, r.clock.t).status).toBe('loading')
  })
})

describe('formatting', () => {
  test('agoText', () => {
    expect(agoText(1000)).toBe('just now')
    expect(agoText(12000)).toBe('12 s ago')
    expect(agoText(180000)).toBe('3 min ago')
    expect(agoText(2 * 3600000)).toBe('2 h ago')
    expect(agoText(4 * 86400000)).toBe('4 d ago')
    expect(agoText(-5)).toBe('just now')
  })

  test('durText', () => {
    expect(durText(40)).toBe('40 ms')
    expect(durText(1234)).toBe('1.2 s')
    expect(durText(15000)).toBe('15 s')
    expect(durText(125000)).toBe('2 min 5 s')
    expect(durText(undefined)).toBe('')
  })

  test('clockText is a time of day', () => {
    expect(clockText(Date.now())).toMatch(/^\d\d:\d\d:\d\d$/)
    expect(clockText('nope')).toBe('')
  })

  test('clipTo cuts with an ellipsis until it fits, and leaves what fits alone', () => {
    const m = (s) => s.length * 10
    expect(clipTo('short', 100, m)).toBe('short')
    const c = clipTo('a_very_long_tool_name', 100, m)
    expect(c.endsWith('…')).toBe(true)
    expect(m(c)).toBeLessThanOrEqual(100)
    expect(clipTo('abc', 5, m)).toBe('a…')
  })
})

describe('the hub passes GET /api/daemon/activity through', () => {
  const hubOver = (answer) => {
    const urls = []
    const hub = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      secrets: { daemon: JSON.stringify({ port: 8785, token: 'tok-tok-tok-tok-tok-tok-tok-tok' }) },
      fetchImpl: async (url, init) => {
        urls.push([String(url), init?.headers?.authorization])
        return answer()
      },
    })
    return { hub, urls }
  }

  test("a daemon's answer comes back as it is, with the query and the token", async () => {
    const { hub, urls } = hubOver(() => Response.json({ ok: true, seq: 3, items: [], clients: [] }))
    const r = await hub.handle('GET', '/api/daemon/activity', '?since=2&limit=100')
    expect(r.status).toBe(200)
    expect(r.json.seq).toBe(3)
    expect(urls[0][0]).toBe('http://127.0.0.1:8785/api/daemon/activity?since=2&limit=100')
    expect(urls[0][1]).toBe('Bearer tok-tok-tok-tok-tok-tok-tok-tok')
  })

  test('a daemon without it answers 404 (not an error, even when the body is not JSON)', async () => {
    const { hub } = hubOver(() => new Response('not found', { status: 404 }))
    const r = await hub.handle('GET', '/api/daemon/activity', '?since=0')
    expect(r.status).toBe(404)
    expect(r.json.ok).toBe(false)
  })

  test('with no pairing it answers 409', async () => {
    const hub = createBrowserHub({ files: createFileStore(memoryAdapter()), fetchImpl: async () => Response.json({}) })
    expect((await hub.handle('GET', '/api/daemon/activity', '?since=0')).status).toBe(409)
  })
})
