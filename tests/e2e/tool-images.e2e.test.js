// A tool that returns a picture (a screenshot): its row in the chat shows a small preview, and opening the row shows the whole picture.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'

const PORT = 19800 + Math.floor(Math.random() * 90)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-toolimg-'))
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

test('a tool row shows its picture small, and the whole picture when it is opened', async () => {
  const png = await sharp({ create: { width: 1280, height: 720, channels: 3, background: '#1f6f8b' } })
    .png()
    .toBuffer()
  const up = await fetch(`${BASE}/api/attachments`, {
    method: 'POST',
    headers: { 'x-file-name': 'screen.png', 'content-type': 'image/png' },
    body: png,
  }).then((r) => r.json())
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => window.zod?.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  await page.evaluate(() => window.zod.startChat?.())
  await page.waitForTimeout(500)
  const image = { url: `/api/attachments/${up.file.id}`, name: 'screen.png' }
  await page.evaluate(
    (image) =>
      window.zod.say('I looked at your screen.', {
        tools: [
          {
            id: 't1',
            name: 'Look at the screen',
            status: 'success',
            result: 'Looked at your screen',
            durationMs: 500,
            image,
            args: { tool: 'computer_screenshot' },
          },
          {
            id: 't2',
            name: 'Click',
            status: 'success',
            result: 'ok',
            durationMs: 50,
            args: { tool: 'computer_click' },
          },
        ],
      }),
    image,
  )
  await page.waitForTimeout(1200)
  // the reply's tool list is folded by default: open it (the calls in it are folded too, and a row shows its picture small anyway)
  let ids = await page.evaluate(() => window.zod.ids())
  await page.evaluate(
    (i) => window.zod.click(i),
    ids.find((i) => /st$/.test(i)),
  )
  await page.waitForTimeout(600)
  ids = await page.evaluate(() => window.zod.ids())
  const preview = ids.find((i) => /tc0t$/.test(i))
  expect(preview).toBeTruthy() // the first row has a preview, the second (no picture) has none
  expect(ids.some((i) => /tc1t$/.test(i))).toBe(false)
  const row = preview.slice(0, -1)
  expect(ids).not.toContain(`${row}p`) // closed: no large picture
  await page.evaluate((id) => window.zod.click(id), row)
  await page.waitForTimeout(800)
  expect(await page.evaluate(() => window.zod.ids())).toContain(`${row}p`) // opened: the whole picture
}, 90_000)
