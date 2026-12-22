// A long tool result is cut with "… N more lines", and "Show more" under it opens all of it ("Show less" folds it again). Real Chrome, throwaway server.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19700 + Math.floor(Math.random() * 90)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-more-'))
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

test('a long result gets Show more, which opens all of it, and Show less folds it', async () => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => window.zod?.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(500)
  const value = Array.from({ length: 40 }, (_, i) => `line ${i}: something the tool printed`).join('\n')
  const short = 'just one line'
  await page.evaluate(
    ({ value, short }) =>
      window.zod.say('ok', {
        tools: [
          {
            id: 't1',
            name: 'Plan',
            status: 'success',
            durationMs: 9,
            args: { tool: 'routine_run', code: 'return 1' },
            result: JSON.stringify({ ok: true, value }),
          },
          {
            id: 't2',
            name: 'Plan',
            status: 'success',
            durationMs: 9,
            args: { tool: 'routine_run', code: 'return 2' },
            result: JSON.stringify({ ok: true, value: short }),
          },
        ],
      }),
    { value, short },
  )
  await page.waitForTimeout(1200)
  // the reply's tool list is folded by default: open it, then the call itself (collapsed by default too)
  let ids = await page.evaluate(() => window.zod.ids())
  await page.evaluate(
    (i) => window.zod.click(i),
    ids.find((i) => /st$/.test(i)),
  )
  await page.waitForTimeout(600)
  ids = await page.evaluate(() => window.zod.ids())
  await page.evaluate(
    (i) => window.zod.click(i),
    ids.find((i) => /tc0$/.test(i)),
  )
  await page.waitForTimeout(600)
  ids = await page.evaluate(() => window.zod.ids())
  const more = ids.find((i) => /tc0m$/.test(i)) // the long result has one
  expect(more).toBeTruthy()
  expect(ids.some((i) => /tc1m$/.test(i))).toBe(false) // a short result has nothing to open
  expect(await page.evaluate(() => window.zod.moreOpen())).toBe(0)
  await page.evaluate((i) => window.zod.click(i), more)
  await page.waitForTimeout(800)
  expect(await page.evaluate(() => window.zod.moreOpen())).toBe(1) // all of it is shown now
  await page.evaluate((i) => window.zod.click(i), more)
  await page.waitForTimeout(800)
  expect(await page.evaluate(() => window.zod.moreOpen())).toBe(0) // Show less folded it again
}, 90_000)
