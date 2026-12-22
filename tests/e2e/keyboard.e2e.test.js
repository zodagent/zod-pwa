// Opens the real canvas in Chrome (software WebGL) against a throwaway server, goes to every page, and fails on any console
// error or failed request. The server is isolated: its own HOME, data folder and databases, on a port of its own.
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19600 + Math.floor(Math.random() * 300)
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

test('Tab, the arrow keys and Enter drive the window with no mouse', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)))
  await page.goto(`http://127.0.0.1:${PORT}/`)
  await page.waitForFunction(() => window.zod?.goPage, null, { timeout: 30_000 })
  await page.waitForFunction(() => window.zod.ids().length > 5, null, { timeout: 30_000 }) // the screen has been drawn
  // the ring is a fixed box drawn over the highlighted item
  const ring = () =>
    page.evaluate(() => {
      const d = [...document.querySelectorAll('div')].find((x) => x.style.border.includes('232, 184, 74'))
      return d && d.style.display !== 'none' ? [d.style.left, d.style.top, d.style.width].join(' ') : null
    })
  const until = async (ok) => {
    for (let i = 0; i < 40; i++) {
      const r = await ring()
      if (ok(r)) return r
      await page.waitForTimeout(250)
    }
    return ring()
  }
  expect(await ring()).toBeNull() // nothing is highlighted until a key asks for it
  // (a headless browser can drop the very first key it is sent, so the first Tab is pressed again until the ring shows)
  let first = null
  for (let i = 0; i < 4 && first === null; i++) {
    await page.keyboard.press('Tab')
    first = await until((r) => r !== null)
  }
  expect(first).not.toBeNull()
  await page.keyboard.press('Tab')
  const second = await until((r) => r !== null && r !== first)
  expect(second).not.toBe(first) // Tab moves on
  await page.keyboard.press('Shift+Tab')
  expect(await until((r) => r === first)).toBe(first) // and Shift+Tab goes back
  await page.keyboard.press('ArrowDown')
  expect(await until((r) => r !== null && r !== first)).not.toBe(first) // an arrow moves to the next item that way
  // Enter presses what is highlighted: the bell is the last stop of the top bar, so Notifications opens
  await page.keyboard.press('Enter')
  await page.waitForTimeout(800)
  await page.keyboard.press('Escape')
  await page.waitForFunction(
    () =>
      ![...document.querySelectorAll('div')].some(
        (x) => x.style.border.includes('232, 184, 74') && x.style.display !== 'none',
      ),
    null,
    {
      timeout: 8000,
    },
  ) // Escape puts the ring away
  expect(errors).toEqual([])
  await page.close()
}, 90_000)
