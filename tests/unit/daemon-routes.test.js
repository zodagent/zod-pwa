import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { daemonApi, daemonDir } from '../../src/server/hub/daemon-routes.js'

// a stand-in for the Go daemon: it answers the same few routes and refuses a wrong token
let server
let dir
const calls = []
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'zod-daemon-test-'))
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(req) {
      const u = new URL(req.url)
      if (u.pathname === '/api/browser/hello') return Response.json({ ok: true, app: 'zod-bridge', daemon: true })
      if (req.headers.get('authorization') !== 'Bearer secret-token')
        return Response.json({ ok: false }, { status: 401 })
      calls.push(`${req.method} ${u.pathname}`)
      return Response.json({ ok: true, paused: u.pathname.endsWith('/pause'), port: server.port, version: '0.1.0' })
    },
  })
  writeFileSync(join(dir, 'state.json'), JSON.stringify({ pid: 1, port: server.port }))
  writeFileSync(join(dir, 'token'), 'secret-token\n')
})
afterAll(() => {
  server.stop(true)
  rmSync(dir, { recursive: true, force: true })
})

describe('daemonDir', () => {
  test('follows each system and the override', () => {
    expect(daemonDir({ ZOD_DAEMON_DIR: '/x' }, 'linux', '/h')).toBe('/x')
    expect(daemonDir({}, 'linux', '/h')).toBe('/h/.config/zod-daemon')
    expect(daemonDir({ XDG_CONFIG_HOME: '/c' }, 'linux', '/h')).toBe('/c/zod-daemon')
    expect(daemonDir({}, 'darwin', '/h')).toBe('/h/Library/Application Support/zod-daemon')
    expect(daemonDir({ APPDATA: 'C:\\A' }, 'win32', 'C:\\h')).toContain('zod-daemon')
  })
})

describe('daemonApi', () => {
  test('a remote caller is refused', async () => {
    const r = await daemonApi({ method: 'GET', seg: ['daemon'], remote: true }, dir)
    expect(r.status).toBe(403)
  })

  test('status reads the daemon with its own token and never returns the token', async () => {
    const r = await daemonApi({ method: 'GET', seg: ['daemon'], remote: false }, dir)
    expect(r.json.running).toBe(true)
    expect(JSON.stringify(r.json)).not.toContain('secret-token')
    expect(calls).toContain('GET /api/daemon/status')
  })

  test('pause and restart are passed on; an unknown action is not', async () => {
    const p = await daemonApi({ method: 'POST', seg: ['daemon', 'pause'], remote: false }, dir)
    expect(p.json.paused).toBe(true)
    await daemonApi({ method: 'POST', seg: ['daemon', 'restart'], remote: false }, dir)
    expect(calls).toContain('POST /api/daemon/restart')
    expect(await daemonApi({ method: 'POST', seg: ['daemon', 'format-disk'], remote: false }, dir)).toBeNull()
  })

  test('when no daemon runs it says so and acts on nothing', async () => {
    const empty = mkdtempSync(join(tmpdir(), 'zod-daemon-none-'))
    try {
      const s = await daemonApi({ method: 'GET', seg: ['daemon'], remote: false }, empty)
      expect(s.json).toEqual({ ok: true, running: false, installed: true })
      const q = await daemonApi({ method: 'POST', seg: ['daemon', 'quit'], remote: false }, empty)
      expect(q.status).toBe(409)
    } finally {
      rmSync(empty, { recursive: true, force: true })
    }
  })
})
