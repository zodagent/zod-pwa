// After a refresh the app always opens Home (a new chat), not the page that was open. Real Chrome, throwaway server, a fake provider.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19840 + Math.floor(Math.random() * 15)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, provider, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-page-'))
  const enc = new TextEncoder()
  const sse = (o) => enc.encode(`data: ${JSON.stringify(o)}\n\n`)
  provider = Bun.serve({
    port: 0,
    fetch: async (req) => {
      if (new URL(req.url).pathname.endsWith('/models')) return Response.json({ data: [{ id: 'fake/model' }] })
      const chunks = [
        { choices: [{ index: 0, delta: { role: 'assistant', content: 'Hello there.' }, finish_reason: null }] },
        { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      ]
      const stream = new ReadableStream({
        start(c) {
          for (const ch of chunks)
            c.enqueue(sse({ id: 'x', object: 'chat.completion.chunk', model: 'fake/model', ...ch }))
          c.enqueue(enc.encode('data: [DONE]\n\n'))
          c.close()
        },
      })
      return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
    },
  })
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
  const f = JSON.parse(
    (await (await fetch(`${BASE}/api/files/workspace/settings.json`)).text().catch(() => '{}')) || '{}',
  )
  await fetch(`${BASE}/api/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      settings: {
        ...f,
        llmModel: 'fake/model',
        llmApiKey: 'sk-fake-0123456789abcdefABCDEF',
        llmBaseUrl: `http://127.0.0.1:${provider.port}/v1`,
        yolo: true,
      },
    }),
  })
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
}, 90_000)

afterAll(async () => {
  await browser?.close()
  server?.kill()
  provider?.stop(true)
  rmSync(dir, { recursive: true, force: true })
})

const viewOf = (page) => page.evaluate(() => ({ view: window.zod['st'].view, sel: window.zod['st'].sel }))
const reloaded = async (page) => {
  await page.reload()
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.send, null, { timeout: 30_000 })
  await page.waitForTimeout(2500)
}

test('a refresh always opens Home: a new chat, whichever page or chat was open', async () => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.send, null, { timeout: 30_000 })
  await page.waitForTimeout(3000)
  expect((await viewOf(page)).view).toBe('chat') // Home is a chat now: a first run starts in one
  // a real chat on the server: view 'chat', with its id
  await page.evaluate(() => {
    window.zod.startChat()
    window.zod.send('hello there')
  })
  await page.waitForTimeout(3000)
  const chat = await viewOf(page)
  expect(chat.view).toBe('chat')
  expect(chat.sel).toBeTruthy()
  await reloaded(page)
  const home = await viewOf(page)
  expect(home.view).toBe('chat')
  expect(home.sel).not.toBe(chat.sel) // not the chat that was open: a new one
  expect(await page.evaluate((id) => (window.zod['st'].msgs[id] || []).length, home.sel)).toBe(0)
  // another page: Updates. After a refresh it is Home again
  await page.evaluate(() => window.zod.goPage('Updates'))
  await page.waitForTimeout(600)
  expect((await viewOf(page)).view).toBe('Updates')
  await reloaded(page)
  expect((await viewOf(page)).view).toBe('chat')
  await page.close()
}, 120_000)
