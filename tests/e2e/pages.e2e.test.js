// Opens the real canvas in Chrome (software WebGL) against a throwaway server, goes to every page, and fails on any console
// error or failed request. The server is isolated: its own HOME, data folder and databases, on a port of its own.
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19600 + Math.floor(Math.random() * 300)
const PAGES = ['Home', 'Settings', 'Notifications']
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-'))
  server = Bun.spawn(['bun', 'run', 'src/server/browser-server.js'], {
    env: {
      ...process.env,
      HOME: join(dir, 'home'),
      ZOD_DATA_DIR: join(dir, 'data'),
      ZOD_AGENT_DB: join(dir, 'agent'),
      ZOD_HUB_PORT: String(PORT),
    },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break
    } catch {}
    await Bun.sleep(500)
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    channel: process.env.CHROME_PATH ? undefined : 'chrome',
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
    ],
  })
}, 60_000)

// one window at a time: every open window tells the object where it is
afterEach(async () => {
  for (const c of browser?.contexts() || []) for (const p of c.pages()) await p.close()
})

afterAll(async () => {
  await browser?.close()
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
})

test('every page opens with no console error and no failed request', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const problems = []
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text().slice(0, 160)}`))
  page.on('pageerror', (e) => problems.push(`page error: ${String(e.message).slice(0, 160)}`))
  page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`))
  await page.goto(`http://127.0.0.1:${PORT}/`)
  await page.waitForFunction(() => window.zod?.goPage, null, { timeout: 30_000 })
  for (const name of PAGES) {
    await page.evaluate((n) => window.zod.goPage(n), name)
    await page.waitForTimeout(700)
  }
  expect(problems).toEqual([])
}, 90_000)

test('a setting the object holds changes how the canvas looks', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const cur = await fetch(`${base}/api/state`).then((r) => r.json())
  const doc = { ...(cur?.data || {}) }
  doc.settings = { ...(doc.settings || {}), appearance: 'light', colorTheme: 'default' }
  await fetch(`${base}/api/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...doc, $keepCrons: true, $keepNotifications: true }),
  })
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.goPage, null, { timeout: 30_000 })
  // the canvas restyles a moment after the page loads: look again until the plate is bright (or give up after about 10 s)
  const measure = async () => {
    const shot = await page.screenshot({ clip: { x: 20, y: 300, width: 40, height: 40 } })
    return page.evaluate(async (b64) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, img.width, img.height).data
      let sum = 0
      for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3
      return sum / (d.length / 4)
    }, shot.toString('base64'))
  }
  let bright = 0
  for (let i = 0; i < 20 && bright <= 150; i++) {
    await page.waitForTimeout(500)
    bright = await measure()
  }
  expect(bright).toBeGreaterThan(150)
}, 60_000)

test('the object knows where the window is and what it holds', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.goPage, null, { timeout: 30_000 })
  await page.waitForTimeout(1500)
  await fetch(`${base}/flow/zod/extend`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'from_object', name: 'From the object', source: 'return { n: 1 }' }),
  })
  await page.evaluate(() => window.zod.goPage('Settings'))
  // the window tells the object where it is a moment later: wait for that, not for a fixed time
  let self
  for (let i = 0; i < 40; i++) {
    self = await fetch(`${base}/flow/zod/self`).then((r) => r.json())
    if (self.window?.view === 'chat') break
    await new Promise((r) => setTimeout(r, 250))
  }
  expect(self.window.view).toBe('chat') // Settings is an answer in the chat now, so the window is in a chat
  expect(self.extensions.map((e) => e.id)).toEqual(['from_object'])
}, 60_000)

test('chats and routines change both ways', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const send = (path, body, method = 'POST') =>
    fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body && JSON.stringify(body),
    }).then((r) => r.json())
  // a saved chat to start from: a plain file in Pi's folder, written by hand
  mkdirSync(join(dir, 'agent', 'chats'), { recursive: true })
  writeFileSync(
    join(dir, 'agent', 'chats', 'e2e-chat.md'),
    '# Old title\n\n- id: e2e-chat\n- created: 2026-01-01T00:00:00.000Z\n- kind: direct\n\n## user\n\nhi\n',
  )
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.chatTitles, null, { timeout: 30_000 })
  await page.waitForFunction(() => window.zod.chatTitles().includes('Old title'), null, { timeout: 10_000 })
  // chats: the object renames, the canvas follows; the canvas renames, the object follows
  await send('/flow/zod/chats', { op: 'rename', id: 'e2e-chat', title: 'Renamed by the object' })
  await page.waitForFunction(() => window.zod.chatTitles().includes('Renamed by the object'), null, { timeout: 10_000 })
  await page.evaluate(() => window.zod.renameChat('e2e-chat', 'Renamed in the canvas'))
  await page.waitForTimeout(800)
  const chats = await fetch(`${base}/flow/zod/chats`).then((r) => r.json())
  expect(chats.chats.map((c) => c.title)).toEqual(['Renamed in the canvas'])
  // the file itself, read through the files API the canvas uses
  const chatFile = await fetch(`${base}/api/files/chats/e2e-chat.md`).then((r) => r.text())
  expect(chatFile).toContain('# Renamed in the canvas')
  expect(chatFile).toContain('\nhi\n')
  await send('/flow/zod/chats', { op: 'delete', id: 'e2e-chat' })
  await page.waitForFunction(() => !window.zod.chatTitles().includes('Renamed in the canvas'), null, {
    timeout: 10_000,
  })
  // routines
  await send('/api/schedules/op', {
    op: 'save',
    id: 'made-by-the-object',
    source: '// by hand — say hi\nasync () => "hi"',
  })
  await page.waitForFunction(() => window.zod.routineTitles().includes('made-by-the-object'), null, { timeout: 10_000 })
  await page.evaluate(() =>
    window.zod.routineOp('save', '', { source: '// by hand — say hi\nasync () => "hi"', id: 'made-in-the-canvas' }),
  )
  await page.waitForTimeout(800)
  const routines = await fetch(`${base}/api/files/workspace/routines/`).then((r) => r.json())
  expect(
    routines.entries
      .map((e) => e.name)
      .filter((n) => n.endsWith('.js'))
      .sort(),
  ).toEqual(['made-by-the-object.js', 'made-in-the-canvas.js'])
  // and the files API keeps the rules: nothing outside workspace/ and state/, nothing climbing out
  expect((await fetch(`${base}/api/files/private/`)).status).toBe(403)
  expect((await fetch(`${base}/api/files/workspace/..%2Fprivate%2Fx`)).status).toBeGreaterThanOrEqual(400)
}, 90_000)

test('the extension side panel is the app itself: narrow, chat only, and it knows the page beside it', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const page = await browser.newPage({ viewport: { width: 420, height: 800 } })
  await page.goto(`${base}/?panel=1`)
  await page.waitForFunction(() => window.zod?.panelInfo, null, { timeout: 30_000 })
  const before = await page.evaluate(() => window.zod.panelInfo())
  expect(before).toMatchObject({ panel: true, sidebar: false, right: false, page: null, context: '' })
  // the extension's panel page tells the app what the active tab shows
  await page.evaluate(() =>
    postMessage(
      { type: 'zod-page', url: 'https://example.com/a', title: 'A page', selection: 'chosen words', text: 'body text' },
      '*',
    ),
  )
  await page.waitForFunction(() => window.zod.panelInfo().page?.title === 'A page', null, { timeout: 5000 })
  const ctx = (await page.evaluate(() => window.zod.panelInfo())).context
  expect(ctx).toContain('A page (https://example.com/a)')
  expect(ctx).toContain('chosen words')
  expect(ctx).toContain('body text')
  // a page without ?panel=1 is the ordinary app and ignores such a message
  const plain = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await plain.goto(`${base}/`)
  await plain.waitForFunction(() => window.zod?.panelInfo, null, { timeout: 30_000 })
  await plain.evaluate(() => postMessage({ type: 'zod-page', url: 'https://x.y', title: 'Nope' }, '*'))
  await plain.waitForTimeout(300)
  expect((await plain.evaluate(() => window.zod.panelInfo())).panel).toBe(false)
  expect((await plain.evaluate(() => window.zod.panelInfo())).page).toBeNull()
}, 60_000)

test('the mode changed while the page is open restyles the canvas at once', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const set = (key, value) =>
    fetch(`${base}/flow/zod/setting`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key, value }),
    }).then((r) => r.json())
  // start dark
  await set('appearance', 'dark')
  await set('colorTheme', 'default')
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.goPage, null, { timeout: 30_000 })
  await page.waitForSelector('#zboot', { state: 'detached', timeout: 15_000 }).catch(() => {}) // the page's own splash (light) stays up for 4 seconds
  await page.waitForTimeout(1500)
  const plate = async () => {
    const shot = await page.screenshot({ clip: { x: 20, y: 300, width: 40, height: 40 } })
    return page.evaluate(async (b64) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, img.width, img.height).data
      let sum = 0
      for (let i = 0; i < d.length; i += 4) sum += (d[i] + d[i + 1] + d[i + 2]) / 3
      return sum / (d.length / 4)
    }, shot.toString('base64'))
  }
  expect(await plate()).toBeLessThan(90)
  // what the agent does: set the mode while the window is open
  await set('appearance', 'light')
  await page.waitForTimeout(1500)
  expect(await plate()).toBeGreaterThan(150)
  await set('appearance', 'dark')
  await page.waitForTimeout(1500)
  expect(await plate()).toBeLessThan(90)
  await set('appearance', 'light')
  await page.waitForTimeout(1500)
  expect(await plate()).toBeGreaterThan(150)
}, 90_000)
