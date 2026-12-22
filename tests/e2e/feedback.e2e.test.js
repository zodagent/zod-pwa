// What Zod says it is doing: a notification the server makes shows as a toast in the open window, a "now doing this" is not left in the bell,
// and what was already in the bell when the window opened is not toasted again. Real Chrome against a throwaway server (its own HOME and data).
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19900 + Math.floor(Math.random() * 90)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-feedback-'))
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
      if ((await fetch(`${BASE}/`)).ok) break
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

afterAll(async () => {
  await browser?.close()
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
})

const add = (item) =>
  fetch(`${BASE}/api/notifications/op`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ op: 'add', item: { kind: 'toast', ...item } }),
  }).then((r) => r.json())

test('a result and a "now doing this" are not kept; a problem is kept in the bell (there are no toasts)', async () => {
  await add({ tone: 'info', title: 'Already there when the window opens' })
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => window.zod?.noteTitles, null, { timeout: 30_000 })
  await page.waitForTimeout(1500)
  await add({ tone: 'info', title: 'Looking at your screen…', ephemeral: true })
  await add({ tone: 'success', title: 'Clicked at 10, 20', ephemeral: true })
  await add({ tone: 'error', title: 'Could not click' })
  // the bell is read again from the files a moment after the push, so it settles: wait for it rather than look at one instant
  await page.waitForFunction(() => window.zod.noteTitles().includes('Could not click'), null, { timeout: 8000 })
  const bell = await page.evaluate(() => window.zod.noteTitles())
  expect(bell).toContain('Could not click')
  expect(bell).not.toContain('Looking at your screen…')
  expect(bell).not.toContain('Clicked at 10, 20')
  await page.close()
}, 90_000)

test('a notification is a card in the chat with Open and Dismiss, and Dismiss takes it away', async () => {
  const long = Array.from({ length: 12 }, (_, i) => `line ${i + 1}: the backup refused this part of the data`).join(
    '\n',
  )
  const { item } = await add({ tone: 'error', title: 'Git backup could not run', body: long })
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => window.zod?.goPage, null, { timeout: 30_000 })
  await page.waitForTimeout(3000)
  await page.evaluate(() => window.zod.goPage('Notifications'))
  // its card has Open, Mark read and Dismiss, numbered by its place in the list: wait until they are drawn
  await page.waitForFunction(
    (id) => {
      const at = (window.zod.st.notes || []).findIndex((n) => n.id === id)
      return at >= 0 && window.zod.ids().includes(`nt${at}_0`) && window.zod.ids().includes(`nt${at}_2`)
    },
    item.id,
    { timeout: 10_000 },
  )
  const at = await page.evaluate((id) => (window.zod.st.notes || []).findIndex((n) => n.id === id), item.id)
  expect(at).toBeGreaterThanOrEqual(0)
  await page.evaluate((i) => window.zod.click(i), `nt${at}_2`) // Dismiss (Open, Mark read, Dismiss: it is unread)
  await page.waitForTimeout(1200)
  expect(await page.evaluate((id) => (window.zod.st.notes || []).some((n) => n.id === id), item.id)).toBe(false) // gone from the list
  await page.close()
}, 90_000)
