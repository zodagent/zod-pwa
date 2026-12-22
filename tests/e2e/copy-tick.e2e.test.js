// Pressing a copy button copies, and the button shows a tick ("Copied") for a moment, then goes back. Real Chrome, throwaway server, a real pointer.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19600 + Math.floor(Math.random() * 90)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-copy-'))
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

test('the Copy button of a code block copies the code and shows a tick for a moment', async () => {
  const ctx = await browser.newContext({
    viewport: { width: 1200, height: 800 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const page = await ctx.newPage()
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => window.zod?.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(500)
  await page.evaluate(() => window.zod.say('Run this:\n\n```sh\nbun run build\n```\n'))
  await page.waitForTimeout(1200)
  const id = (await page.evaluate(() => window.zod.ids())).find((i) => /^cc\d/.test(i))
  const box = await page.evaluate((i) => window.zod.box(i), id)
  expect(await page.evaluate(() => window.zod.copiedNow())).toBe('')
  await page.mouse.move(box.x + box.w / 2, box.y + box.h / 2)
  await page.waitForTimeout(150)
  await page.mouse.down()
  await page.mouse.up()
  await page.waitForTimeout(400)
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('bun run build')
  expect(await page.evaluate(() => window.zod.copiedNow())).toBe(id) // the tick is on this button
  await page.waitForTimeout(2200)
  expect(await page.evaluate(() => window.zod.copiedNow())).toBe('') // and it has gone back
}, 90_000)
