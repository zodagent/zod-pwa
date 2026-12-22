// An extension older than the app updates itself: the app's welcome carries the version it has, the extension reloads once to pick up the files in its
// folder, and when it still reports the old version afterwards the person is told once. A stand-in copy of the extension says it is version 1.0.0.
// Real Chrome with that copy loaded, and a real Zod hub.
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isolatedExtension } from './extension-copy.js'

const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const dir = mkdtempSync(join(tmpdir(), 'zod-extupd-'))
const old = join(dir, 'ext-1.0.0')
for (const [k, v] of Object.entries({
  ZOD_DB_PATH: 'z.sqlite',
  ZOD_AGENT_DB: 'a.sqlite',
  ZOD_DATA_DIR: 'data',
  ZOD_FILES_DIR: 'files',
  ZOD_PLUGINS_DIR: 'plugins',
  ZOD_CONNECTORS_DIR: 'connectors',
  ZOD_LIBRARY_FILE: 'library.json',
  ZOD_BOOKS_DB: 'books.sqlite',
  ZOD_BACKUPS_DIR: 'backups',
}))
  process.env[k] = join(dir, v)
process.env.ZOD_HUB_PORT = String(20000 + Math.floor(Math.random() * 20000))
process.env.NODE_ENV = 'test'

let chrome
let browser
let hub
let B
let ctx
let extId = ''
let skip = ''
describe.skipIf(!existsSync(CHROME))('an extension older than the app', () => {
  beforeAll(async () => {
    isolatedExtension(old, { version: '1.0.0' }) // says it is 1.0.0, and finds only this test's hub
    const db = await import('../../src/server/core/settings.js')
    db.updateSettings(() => ({ browserControl: true }))
    B = await import('../../src/server/agent/browser.js')
    const { startLocalHub } = await import('../../src/server/hub/local-hub.js')
    hub = startLocalHub({
      name: 'ext update test',
      version: 'test',
      staticDir: resolve(import.meta.dir, '../../dist-desktop'),
    })
    const { chromium } = await import('playwright')
    const cport = 9400 + Math.floor(Math.random() * 400)
    chrome = Bun.spawn(
      [
        CHROME,
        '--headless=new',
        '--no-sandbox',
        `--remote-debugging-port=${cport}`,
        '--enable-unsafe-extension-debugging',
        `--user-data-dir=${join(dir, 'profile')}`,
        'about:blank',
      ],
      { stdout: 'ignore', stderr: 'ignore' },
    )
    let info = null
    for (let i = 0; i < 40 && !info; i++) {
      await new Promise((r) => setTimeout(r, 250))
      try {
        info = await (await fetch(`http://127.0.0.1:${cport}/json/version`)).json()
      } catch {
        /* not up yet */
      }
    }
    if (!info) {
      skip = 'Chrome did not start'
      return
    }
    const sock = new WebSocket(info.webSocketDebuggerUrl)
    await new Promise((r) => {
      sock.onopen = r
    })
    const loaded = await new Promise((res) => {
      sock.onmessage = (m) => res(JSON.parse(m.data))
      sock.send(JSON.stringify({ id: 1, method: 'Extensions.loadUnpacked', params: { path: old } }))
    })
    sock.close()
    if (!loaded.result) {
      skip = 'this Chrome would not load the extension'
      return
    }
    extId = loaded.result.id
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${cport}`)
    ctx = browser.contexts()[0]
    const mine = () => ctx.serviceWorkers().find((w) => w.url().includes(loaded.result.id))
    for (let i = 0; i < 40 && !mine(); i++) await new Promise((r) => setTimeout(r, 250))
    if (!mine()) {
      skip = "the extension's service worker did not start"
      return
    }
    // A Chrome driven over the debugging protocol unloads the extension on chrome.runtime.reload() instead of restarting it, so the call is replaced by a
    // counter: what is tested is that the extension asks for a reload once per offered version, which is the extension's own decision.
    await mine().evaluate(
      ([address]) => {
        globalThis.__reloads = 0
        chrome.runtime.reload = () => {
          globalThis.__reloads++
        }
        return chrome.storage.local.set({ address, token: '', paused: false })
      },
      [`http://127.0.0.1:${hub.port}`],
    )
  }, 90000)
  afterAll(async () => {
    try {
      await browser?.close()
    } catch {
      /* closed */
    }
    try {
      chrome?.kill()
    } catch {
      /* gone */
    }
    try {
      hub?.server?.stop(true)
    } catch {
      /* stopped */
    }
    rmSync(dir, { recursive: true, force: true })
  })

  test('it asks to reload once when the app carries a newer version, not twice for the same one, and the person is told once that it is still old', async () => {
    if (skip) return console.warn(`[skip] ${skip}`)
    const { EXTENSION_VERSION } = await import('../../src/server/agent/extension-pack.js')
    const { readNotifications } = await import('../../src/server/core/notifications.js')
    const sw = () => ctx.serviceWorkers().find((w) => w.url().includes(extId))
    const read = () =>
      sw().evaluate(async () => ({ reloads: globalThis.__reloads, ...(await chrome.storage.local.get('reloadedFor')) }))
    // it pairs with the app, which says in the welcome that it carries EXTENSION_VERSION: the extension (1.0.0) asks to reload, and remembers for which version
    for (let i = 0; i < 160 && !B.connected(); i++) await new Promise((r) => setTimeout(r, 250))
    expect(B.status().browsers[0].version).toBe('1.0.0')
    let now = await read()
    for (let i = 0; i < 40 && now.reloads !== 1; i++) {
      await new Promise((r) => setTimeout(r, 250))
      now = await read()
    }
    expect(now).toEqual({ reloads: 1, reloadedFor: EXTENSION_VERSION })
    // it connects again (the link drops, the extension looks again by itself) and is offered the same version: no second reload
    await sw().evaluate(async () => {
      chrome.storage.local.set({ paused: true }) // every link is closed...
      await new Promise((r) => setTimeout(r, 500))
      await chrome.storage.local.set({ paused: false }) // ...and made again
    })
    for (let i = 0; i < 120 && !B.connected(); i++) await new Promise((r) => setTimeout(r, 250))
    await new Promise((r) => setTimeout(r, 2500)) // the welcome of the new link has come by now
    expect((await read()).reloads).toBe(1)
    // it did not become the new version (its folder is the old one): the bell says so, once
    let said = []
    for (let i = 0; i < 120 && !said.length; i++) {
      await new Promise((r) => setTimeout(r, 250))
      said = readNotifications().filter((n) => /Zod Browser extension in Chrome is 1\.0\.0/.test(n.title))
    }
    expect(said).toHaveLength(1)
    expect(said[0].title).toContain(EXTENSION_VERSION)
    expect(said[0].body).toMatch(/chrome:\/\/extensions/)
  }, 90000)

  test("a host that does not take the extension's token is left alone quietly: no socket is opened, and it is not tried every few seconds", async () => {
    if (skip) return console.warn(`[skip] ${skip}`)
    const hits = { plain: 0, upgrade: 0 }
    const fake = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch(req) {
        const u = new URL(req.url)
        if (u.pathname === '/api/browser/hello')
          return Response.json({ ok: true, app: 'zod', version: 'fake', extensionVersion: '1.0.0' })
        if (u.pathname === '/api/browser') return new Response('busy', { status: 500 }) // cannot hand out its token just now
        if (u.pathname === '/zod-browser') {
          if (req.headers.get('upgrade')) hits.upgrade++
          else hits.plain++
          return new Response('wrong pairing token', { status: 401 })
        }
        return new Response('no', { status: 404 })
      },
    })
    try {
      const sw = ctx.serviceWorkers().find((w) => w.url().includes(extId))
      // the extension holds an old token, and the host cannot say what the right one is: it used to open a socket every 5 s and be refused every time
      await sw.evaluate(
        ([address]) => chrome.storage.local.set({ address, token: 'stale-token', paused: false }),
        [`http://127.0.0.1:${fake.port}`],
      )
      await new Promise((r) => setTimeout(r, 14000))
      expect(hits.upgrade).toBe(0) // no socket was opened with a token the host refuses
      expect(hits.plain).toBeGreaterThan(0) // it did ask the host once whether the token is taken
      expect(hits.plain).toBeLessThanOrEqual(2) // and then left it alone, not every 5 s
    } finally {
      fake.stop(true)
    }
  }, 60000)
})
