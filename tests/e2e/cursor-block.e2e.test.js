// The typing cursor is one plain block in the theme's primary colour, everywhere: in the composer, in a chat reply being written, and in the
// search field. Real Chrome, throwaway server, real pixels from the screen.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19600 + Math.floor(Math.random() * 300)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-cursor-'))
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

// the widest run of the primary colour (the default theme's #e8b84a) that repeats down the rows: the cursor block
const blockOf = (page, clip) =>
  page.screenshot({ clip }).then((shot) =>
    page.evaluate(async (b64) => {
      const img = new Image()
      img.src = `data:image/png;base64,${b64}`
      await img.decode()
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      const g = c.getContext('2d')
      g.drawImage(img, 0, 0)
      const d = g.getImageData(0, 0, img.width, img.height).data
      const rows = []
      for (let y = 0; y < img.height; y++) {
        let a = -1
        for (let x = 0; x <= img.width; x++) {
          const i = (y * img.width + x) * 4
          const hit =
            x < img.width && Math.abs(d[i] - 232) < 22 && Math.abs(d[i + 1] - 184) < 22 && Math.abs(d[i + 2] - 74) < 22
          if (hit && a < 0) a = x
          else if (!hit && a >= 0) {
            rows.push([a, x - 1, y])
            a = -1
          }
        }
      }
      // the same x-run on many rows is a solid vertical block
      const runs = {}
      for (const [a, b, y] of rows) {
        const k = `${a}-${b}`
        const r = (runs[k] = runs[k] || { w: b - a + 1, rows: 0, ys: [] })
        r.rows++
        r.ys.push(y)
      }
      return Object.entries(runs)
        .map(([k, v]) => ({ k, w: v.w, rows: v.rows }))
        .sort((p, q) => q.rows - p.rows)
        .slice(0, 8)
    }, shot.toString('base64')),
  )

test('the cursor is one block in the primary colour in the composer, in the chat and in search', async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)))
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.startChat, null, { timeout: 30_000 })
  await page.waitForTimeout(3500)
  const isBlock = (xs) => xs.some((r) => r.w >= 2 && r.w <= 6 && r.rows >= 7)

  // the composer: the cursor after what was typed
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(600)
  await page.keyboard.type('h')
  await page.waitForTimeout(700)
  expect(isBlock(await blockOf(page, { x: 300, y: 770, width: 700, height: 90 }))).toBe(true)

  // the chat: the cursor of a reply still being written
  await page.evaluate(() => {
    const NL = String.fromCharCode(10)
    window.zod.sayUser('hi')
    window.zod.say(`${NL}${NL}The reply is arriving now and the cursor sits at its end.`, { stream: true })
    window.zod.setBusy(true)
  })
  await page.waitForTimeout(1200)
  expect(isBlock(await blockOf(page, { x: 300, y: 200, width: 700, height: 300 }))).toBe(true)

  // search: the sidebar's search box has the keyboard and text
  await page.evaluate(() => {
    const st = window.zod['st']
    st.searching = true
    st.kb = 'search'
    st.search = 'abc'
    window.zod.redraw()
  })
  await page.waitForTimeout(500)
  expect(isBlock(await blockOf(page, { x: 0, y: 40, width: 420, height: 160 }))).toBe(true)
  expect(errors).toEqual([])
}, 120_000)
