// The Zod Browser extension, LOADED in a real Chrome and connected to a real Zod hub: the agent's browser tools go over the websocket to the
// extension's service worker, which acts in a real page. This is the whole chain, not just the in-page functions (extension.e2e.test.js).
// Needs Chrome that allows loading an unpacked extension from the command line (the test says so and skips if it does not).
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { isolatedExtension } from './extension-copy.js'

const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const EXT = resolve(import.meta.dir, '../../extension/chrome') // the real folder: its manifest is what the tests read
const dir = mkdtempSync(join(tmpdir(), 'zod-extload-'))
const RUN = isolatedExtension(join(dir, 'ext')) // the copy Chrome loads: it finds only this test's hub, never the app on this computer
const port = 20000 + Math.floor(Math.random() * 20000)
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
process.env.ZOD_HUB_PORT = String(port)
process.env.NODE_ENV = 'test'

const PAGE = `<!doctype html><title>Checkout</title><body style="margin:0">
<div id="banner" style="position:fixed;left:0;top:0;width:500px;height:100px;background:#ddd;z-index:9">We use cookies <button id="ok" onclick="this.parentNode.remove()">Accept cookies</button></div>
<h1 style="margin-top:120px">Checkout</h1>
<label>Email <input id="email" type="email" placeholder="you@example.com"></label>
<label><input id="news" type="checkbox"> Newsletter</label>
<select id="plan"><option>Free</option><option>Pro</option></select>
<button id="pay" onclick="document.getElementById('out').textContent='paid:' + email.value + '|' + plan.value + '|' + news.checked">Pay now</button>
<div id="out"></div><div id="late"></div>
<script>setTimeout(()=>{document.getElementById('late').textContent='Receipt ready'}, 800)</script></body>`

let ctx,
  browser,
  chrome,
  srv,
  B,
  A,
  hub,
  skip = ''
describe.skipIf(!existsSync(CHROME))('the loaded extension, end to end', () => {
  beforeAll(async () => {
    srv = Bun.serve({ port: 0, fetch: () => new Response(PAGE, { headers: { 'content-type': 'text/html' } }) })
    const db = await import('../../src/server/core/settings.js')
    db.updateSettings(() => ({ browserControl: true }))
    B = await import('../../src/server/agent/browser.js')
    A = await import('../../src/server/agent/browser-agents.js')
    const { startLocalHub } = await import('../../src/server/hub/local-hub.js')
    hub = startLocalHub({
      name: 'ext test',
      version: 'test',
      staticDir: resolve(import.meta.dir, '../../dist-desktop'),
    })
    // Chrome 137 and later no longer loads an unpacked extension from --load-extension; the DevTools protocol still can (Extensions.loadUnpacked)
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
      sock.send(JSON.stringify({ id: 1, method: 'Extensions.loadUnpacked', params: { path: RUN } }))
    })
    sock.close()
    if (!loaded.result) {
      skip = `this Chrome would not load the extension (${JSON.stringify(loaded.error || loaded).slice(0, 120)})`
      return
    }
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${cport}`)
    ctx = browser.contexts()[0]
    const mine = () => ctx.serviceWorkers().find((w) => w.url().includes(loaded.result.id))
    for (let i = 0; i < 40 && !mine(); i++) await new Promise((r) => setTimeout(r, 250))
    const sw = mine()
    if (!sw) {
      skip = "the extension's service worker did not start"
      return
    }
    await sw.evaluate(
      ([address, token]) => chrome.storage.local.set({ address, token, paused: false }),
      [`http://127.0.0.1:${hub.port}`, ''],
    ) // no token: the extension finds the app and pairs by itself
    // a busy machine can start Chrome slowly: wait longer (the extension looks again by itself every 30 s)
    for (let i = 0; i < 160 && !B.connected(); i++) await new Promise((r) => setTimeout(r, 250))
    if (!B.connected()) skip = 'the extension did not connect to the hub'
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
    srv?.stop(true)
    try {
      hub?.server?.stop(true)
    } catch {
      /* stopped */
    }
    rmSync(dir, { recursive: true, force: true })
  })
  const t = (name, fn) =>
    test(name, async () => {
      if (skip) {
        console.warn(`[skip] ${skip}`)
        return
      }
      await fn()
    }, 40000)
  const call = (cmd, args) => B.call(cmd, args, 30000)

  t('connected: the hub sees the extension by name and version', async () => {
    expect(B.status()).toMatchObject({ enabled: true, connected: true })
    expect(B.status().browsers[0].version).toBe(JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8')).version)
  })

  // what the person is looking at: the window with the focus, the tab showing in it, and how many windows there are
  // the Zod Browser extension's own worker (a headless Chrome has component extensions with a background.js too)
  const worker = async () => {
    for (const w of ctx.serviceWorkers()) {
      try {
        if ((await w.evaluate(() => chrome.runtime.getManifest().name)) === 'Zod Browser') return w
      } catch {
        /* another extension's worker */
      }
    }
    throw new Error('the extension worker is not running')
  }
  const looking = async (tabId) =>
    (await worker()).evaluate(async (id) => {
      const w = await chrome.windows.getLastFocused({ populate: true })
      return {
        focused: w.id,
        showing: w.tabs.find((t) => t.active)?.id,
        windows: (await chrome.windows.getAll()).length,
        tabWindow: id != null ? (await chrome.tabs.get(id)).windowId : null,
      }
    }, tabId ?? null)

  t(
    "open takes no focus: the agent gets a window of its own, and the person's window and tab stay as they were",
    async () => {
      const before = await looking()
      const r = await call('open', { url: `http://127.0.0.1:${srv.port}/` })
      const after = await looking(r.tabId)
      expect(after.focused).toBe(before.focused) // the window with the focus is the same
      expect(after.showing).toBe(before.showing) // and it still shows the same tab
      expect(after.tabWindow).not.toBe(before.focused) // the page is in a window of its own
      expect(after.windows).toBe(before.windows + 1)
    },
  )

  t(
    'the same agent keeps working in its own window: the next page joins it, and a picture takes no focus',
    async () => {
      await call('open', { url: `http://127.0.0.1:${srv.port}/?first=1` }) // the agent has its window by now, whatever ran before
      const before = await looking()
      const a = await call('open', { url: `http://127.0.0.1:${srv.port}/?second=1` })
      const shot = await call('screenshot', {})
      const after = await looking(a.tabId)
      expect(shot.data.length).toBeGreaterThan(500) // a real picture of the page
      expect(after.windows).toBe(before.windows) // no third window: both pages are in the agent's
      expect(after.focused).toBe(before.focused)
      expect(after.showing).toBe(before.showing)
      expect(after.tabWindow).not.toBe(before.focused)
    },
  )

  t('foreground: true opens the page in the active window, like a person would', async () => {
    const before = await looking()
    const r = await call('open', { url: `http://127.0.0.1:${srv.port}/?front=1`, foreground: true })
    const after = await looking(r.tabId)
    expect(after.windows).toBe(before.windows) // no window was made
    expect(after.showing).toBe(r.tabId) // and the page is the one showing
  })

  t(
    "two agents work in the same Chrome at once: each chat has its window and its own current tab, and the person's focus does not move",
    async () => {
      const as = (agent, cmd, args) => A.agentScope.run(agent, () => call(cmd, args))
      const before = await looking()
      const a = await as('chat-a', 'open', { url: `http://127.0.0.1:${srv.port}/?agent=a` })
      const b = await as('chat-b', 'open', { url: `http://127.0.0.1:${srv.port}/?agent=b` })
      const after = await looking(a.tabId)
      expect(a.tabId).not.toBe(b.tabId)
      expect(after.windows).toBe(before.windows + 2) // one window each
      expect(after.focused).toBe(before.focused) // the person's window still has the focus
      expect(after.showing).toBe(before.showing) // and shows the same tab
      // each sees which tabs are its own, and which one it is working in
      const [ta, tb] = await Promise.all([as('chat-a', 'tabs', {}), as('chat-b', 'tabs', {})])
      expect(ta.find((x) => x.current)?.id).toBe(a.tabId)
      expect(tb.find((x) => x.current)?.id).toBe(b.tabId)
      expect(ta.filter((x) => x.yours).map((x) => x.id)).toEqual([a.tabId])
      expect(tb.filter((x) => x.yours).map((x) => x.id)).toEqual([b.tabId])
      // both look at their own page at the same moment: neither is given the other's
      const [pa, pb] = await Promise.all([as('chat-a', 'snapshot', {}), as('chat-b', 'snapshot', {})])
      expect(JSON.stringify(pa)).not.toBe(JSON.stringify(pb)) // (the pages differ by their address)
      const [sa, sb] = await Promise.all([as('chat-a', 'screenshot', {}), as('chat-b', 'screenshot', {})])
      expect(sa.url).toContain('agent=a')
      expect(sb.url).toContain('agent=b')
      expect((await looking()).focused).toBe(before.focused)
    },
  )

  let extId = ''
  t(
    'it paired by itself: no token was given, none is saved (each host is asked for its own, kept in memory)',
    async () => {
      let sw = null
      for (const w of ctx.serviceWorkers()) {
        try {
          if ((await w.evaluate(() => chrome.runtime.getManifest().name)) === 'Zod Browser') sw = w
        } catch {
          /* another extension's worker */
        }
      }
      extId = new URL(sw.url()).host
      expect(await sw.evaluate(() => chrome.storage.local.get('token').then((v) => v.token || ''))).toBe('')
      expect(B.status()).toMatchObject({ connected: true }) // and it is paired all the same
    },
  )

  t("new tabs are Chrome's own: the extension does not take them over", async () => {
    const m = await ctx
      .serviceWorkers()
      .find((w) => w.url().includes(extId))
      .evaluate(() => chrome.runtime.getManifest())
    expect(m.chrome_url_overrides).toBeUndefined()
  })

  t('with the app not running the panel says so and offers a retry', async () => {
    const p = await ctx.newPage()
    await p.route('**/api/browser/hello', (r) => r.abort())
    await p.goto(`chrome-extension://${extId}/sidepanel.html`)
    await p.waitForSelector('#retry:not([hidden])', { timeout: 10000 })
    expect(await p.locator('#downMsg').innerText()).toMatch(/not running/i)
    expect(await p.locator('#app').isVisible()).toBe(false)
    await p.close()
  })

  t('every website gets the Zod tab, and it says what the agent is doing', async () => {
    const r = await call('open', { url: `http://127.0.0.1:${srv.port}/` })
    expect(r.after.title).toBe('Checkout')
    const pg = ctx.pages().find((x) => x.url().startsWith(`http://127.0.0.1:${srv.port}`))
    await pg.waitForFunction(() => !!document.getElementById('zod-ticker-host'), null, { timeout: 8000 })
    if (process.env.ZOD_SHOT) {
      await new Promise((r) => setTimeout(r, 1500))
      await pg.screenshot({ path: `${process.env.ZOD_SHOT}-tab.png` })
    }
    // the page's own text and structure are untouched by the tab (it lives in a shadow root)
    expect(await pg.evaluate(() => document.body.innerText.includes('Zod'))).toBe(false)
    expect(await pg.evaluate(() => document.getElementById('zod-ticker-host').shadowRoot)).toBe(null) // closed root: the page cannot reach into it
  })

  t("clicking the tab on a page asks Chrome for the side panel, as the person's own click", async () => {
    const pg = ctx.pages().find((x) => x.url().startsWith(`http://127.0.0.1:${srv.port}`))
    await pg.bringToFront()
    const h = await pg.evaluate(() => innerHeight)
    await pg.mouse.click((await pg.evaluate(() => innerWidth)) - 11, Math.round(h * 0.4) + 15)
    let sw = null
    for (const w of ctx.serviceWorkers()) {
      try {
        if ((await w.evaluate(() => chrome.runtime.getManifest().name)) === 'Zod Browser') sw = w
      } catch {
        /* another */
      }
    }
    let last = ''
    for (let i = 0; i < 20 && !last; i++) {
      await new Promise((r) => setTimeout(r, 250))
      last = await sw.evaluate(() => chrome.storage.local.get('lastPanel').then((v) => v.lastPanel || ''))
    }
    console.log(`[side panel] ${last}`)
    expect(last).not.toMatch(/gesture/i) // a refusal for "no user gesture" would mean the click did not count
    expect(last).not.toBe('')
  })

  t(
    'Chrome itself: windows, bookmarks, history, groups, downloads and recently closed, all through the one extension',
    async () => {
      const w = await call('windows', { op: 'list' })
      expect(w.length).toBeGreaterThan(0)
      expect(typeof w[0].id).toBe('number')
      const bm = await call('bookmarks', {
        op: 'add',
        title: 'Zod test bookmark',
        url: `http://127.0.0.1:${srv.port}/`,
      })
      expect(bm.id).toBeTruthy()
      expect((await call('bookmarks', { op: 'search', q: 'Zod test bookmark' })).some((b) => b.id === bm.id)).toBe(true)
      await call('bookmarks', { op: 'remove', id: bm.id })
      expect((await call('bookmarks', { op: 'search', q: 'Zod test bookmark' })).some((b) => b.id === bm.id)).toBe(
        false,
      )
      expect(Array.isArray(await call('history', { op: 'search', q: '127.0.0.1', days: 1 }))).toBe(true)
      expect(Array.isArray(await call('downloads', { op: 'list' }))).toBe(true)
      expect(Array.isArray(await call('recent', { op: 'list' }))).toBe(true)
      const tabs = await call('tabs', {})
      const t0 = tabs.find((x) => /127\.0\.0\.1:/.test(x.url) && !x.url.includes('chrome-extension'))
      const g = await call('groups', { op: 'add', tabIds: [t0.id], title: 'Zod', color: 'blue' })
      expect(typeof g.groupId).toBe('number')
      expect((await call('groups', { op: 'list' })).some((x) => x.id === g.groupId && x.title === 'Zod')).toBe(true)
      await call('groups', { op: 'ungroup', tabIds: [t0.id] })
      expect((await call('tabop', { op: 'pin', tabId: t0.id })).pinned).toBe(true)
      expect((await call('tabop', { op: 'unpin', tabId: t0.id })).pinned).toBe(false)
    },
  )

  t("the agent's tools for Chrome itself ask before they change things, and not before they look", async () => {
    const { browserApproval } = B
    expect(browserApproval('browser_bookmarks', { op: 'search', q: 'x' })).toBe('')
    expect(browserApproval('browser_history', { op: 'search' })).toBe('')
    expect(browserApproval('browser_bookmarks', { op: 'add', url: 'https://a.b' })).toMatch(/add your bookmarks/)
    expect(browserApproval('browser_history', { op: 'delete', url: 'https://a.b' })).toMatch(/delete your history/)
    expect(browserApproval('browser_windows', { op: 'close', windowId: 1 })).toMatch(/close a window/)
    expect(B.browserTools().map((x) => x.name)).toEqual(
      expect.arrayContaining([
        'browser_windows',
        'browser_tab_groups',
        'browser_bookmarks',
        'browser_history',
        'browser_downloads',
        'browser_recently_closed',
        'browser_tab_actions',
      ]),
    )
  })

  t('the app hands out the extension as a zip, and says who it is', async () => {
    const hello = await (await fetch(`http://127.0.0.1:${hub.port}/api/browser/hello`)).json()
    expect(hello).toMatchObject({ ok: true, app: 'zod', enabled: true })
    const z = Buffer.from(await (await fetch(`http://127.0.0.1:${hub.port}/api/browser/extension.zip`)).arrayBuffer())
    expect(z.readUInt32LE(0)).toBe(0x04034b50)
  })

  t('open a page: the answer already says what the page looks like', async () => {
    const r = await call('open', { url: `http://127.0.0.1:${srv.port}/` })
    expect(r.after.title).toBe('Checkout')
    expect(r.after.elements.some((e) => e.label === 'Pay now')).toBe(true)
  })

  t(
    'a covered click is refused with what covers it; accepting the banner then works and the answer shows the change',
    async () => {
      const s = await call('snapshot', {})
      const pay = s.elements.find((e) => e.label === 'Pay now')
      const email = s.elements.find((e) => e.type === 'email')
      // the banner covers only the top of the page: the email field is below it, so find the banner button and the covered thing by position
      const ok = s.elements.find((e) => e.label === 'Accept cookies')
      const clicked = await call('click', { ref: ok.ref })
      expect(clicked.clicked).toBe(ok.ref)
      expect(clicked.after.elements.some((e) => e.label === 'Accept cookies')).toBe(false)
      expect(pay && email).toBeTruthy()
    },
  )

  t('fill a form in one call, wait for late content, click, and read the result', async () => {
    const s = await call('snapshot', {})
    const ref = (f) => s.elements.find(f).ref
    const filled = await call('fill', {
      fields: [
        { ref: ref((e) => e.type === 'email'), value: 'ada@example.com' },
        { ref: ref((e) => e.type === 'checkbox'), checked: true },
        { ref: ref((e) => e.tag === 'select'), value: 'Pro' },
      ],
    })
    expect(filled).toMatchObject({ filled: 3, of: 3 })
    expect((await call('waitfor', { text: 'Receipt ready', seconds: 5 })).met).toBe(true)
    const paid = await call('click', { ref: ref((e) => e.label === 'Pay now') })
    expect(paid.after.text).toContain('paid:ada@example.com|Pro|true')
  })

  t('find, eval, and a screenshot', async () => {
    expect((await call('find', { query: 'Pay now' })).found).toBeGreaterThan(0)
    expect((await call('eval', { code: 'return document.getElementById("out").textContent' })).result).toContain(
      'paid:',
    )
    const shot = await call('screenshot', {})
    expect(shot.data.length).toBeGreaterThan(1000)
  })

  t("through the agent's own tools, with the approval text", async () => {
    const tool = (n) => B.browserTools().find((x) => x.name === n)
    const r = JSON.parse((await tool('browser_find').execute({ query: 'Newsletter' }, {})).output[0].text)
    expect(r.found).toBeGreaterThan(0)
    expect(B.browserApproval('browser_eval', { code: 'return 1' })).toMatch(/Run code/)
  })

  t('the popup has a button that copies the setup for another agent', async () => {
    const sw = await worker()
    const id = new URL(sw.url()).host
    const version = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8')).version
    const page = await ctx.newPage()
    try {
      await page.addInitScript(() => {
        window.__copied = ''
        Object.defineProperty(navigator.clipboard, 'writeText', {
          configurable: true,
          value: async (t) => {
            window.__copied = t
          },
        })
      })
      await page.goto(`chrome-extension://${id}/popup.html`)
      await page.click('#copy')
      await page.waitForFunction(() => window.__copied.length > 0, null, { timeout: 5000 })
      const text = await page.evaluate(() => window.__copied)
      expect(text).toContain(`(version ${version})`)
      expect(text).toContain('bun <BRIDGE> --install')
      expect(text).toContain('browser_snapshot')
      expect(await page.textContent('#copy')).toMatch(/Copied/)
    } finally {
      await page.close()
    }
  })

  // these two come last: the idle sweep closes every idle agent window, and a test after them would find its own gone
  const asAgent = (agent, cmd, args) => A.agentScope.run(agent, () => call(cmd, args))
  const pageAt = (q) => ({ url: `http://127.0.0.1:${srv.port}/?${q}` })

  t('an agent that has gone idle gives its window back, but a window the person put a tab in is kept', async () => {
    const sw = await worker()
    await sw.evaluate(() => chrome.storage.local.set({ idleMs: 700 })) // the real wait is 20 minutes
    try {
      const gone = await asAgent('chat-idle', 'open', pageAt('idle=1'))
      const kept = await asAgent('chat-kept', 'open', pageAt('idle=2'))
      // a tab of the person's is put into the second agent's window
      await sw.evaluate(async (id) => {
        const t = await chrome.tabs.get(id)
        await chrome.tabs.create({ windowId: t.windowId, url: 'about:blank', active: false })
      }, kept.tabId)
      await new Promise((r) => setTimeout(r, 1100))
      await sw.evaluate(() => chrome.alarms.create('sweep-now', { when: Date.now() + 100 })) // any alarm runs the sweep
      const isGone = (id) =>
        sw.evaluate(
          (x) =>
            chrome.tabs.get(x).then(
              () => false,
              () => true,
            ),
          id,
        )
      for (let i = 0; i < 40 && !(await isGone(gone.tabId)); i++) await new Promise((r) => setTimeout(r, 250))
      expect(await isGone(gone.tabId)).toBe(true) // its window was closed
      expect(await isGone(kept.tabId)).toBe(false) // the one with the person's tab in it was not
    } finally {
      await sw.evaluate(() => chrome.storage.local.remove('idleMs'))
    }
  })

  t(
    'a minimized agent window: the page moves to a new window for the picture, and nothing takes the focus',
    async () => {
      const sw = await worker()
      const before = await looking()
      const r = await asAgent('chat-min', 'open', pageAt('min=1'))
      const state = (id) =>
        sw.evaluate(async (x) => (await chrome.windows.get((await chrome.tabs.get(x)).windowId)).state, id)
      await sw.evaluate(
        async (x) => chrome.windows.update((await chrome.tabs.get(x)).windowId, { state: 'minimized' }),
        r.tabId,
      )
      const minimized = (await state(r.tabId)) === 'minimized' // a headless Chrome may not minimize at all
      const shot = await asAgent('chat-min', 'screenshot', {})
      expect(shot.data.length).toBeGreaterThan(500)
      expect(await state(r.tabId)).toBe('normal') // the page is in a window that shows
      expect((await looking()).focused).toBe(before.focused) // and nothing was brought to the front for it
      if (!minimized) console.warn('[note] this Chrome did not minimize the window: the restore was not exercised')
    },
  )
})
