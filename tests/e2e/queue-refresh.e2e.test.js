// A message queued while a reply is streaming must still be waiting after the page is refreshed (and the window comes back to the chat it was in). Real Chrome, throwaway server, a fake streaming provider.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19860 + Math.floor(Math.random() * 20)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, provider, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-queue-'))
  const enc = new TextEncoder()
  const sse = (o) => enc.encode(`data: ${JSON.stringify(o)}\n\n`)
  // a provider that streams slowly: the reply is still arriving when the page is refreshed
  provider = Bun.serve({
    port: 0,
    fetch: async (req) => {
      if (new URL(req.url).pathname.endsWith('/models')) return Response.json({ data: [{ id: 'fake/model' }] })
      let closed = false
      const stream = new ReadableStream({
        start(c) {
          let i = 0
          const t = setInterval(() => {
            if (closed) return clearInterval(t)
            i++
            try {
              c.enqueue(
                sse({
                  id: 'x',
                  object: 'chat.completion.chunk',
                  model: 'fake/model',
                  choices: [
                    {
                      index: 0,
                      delta: { role: 'assistant', content: i === 1 ? 'Working on it. ' : 'still going. ' },
                      finish_reason: null,
                    },
                  ],
                }),
              )
            } catch {}
            if (i > 150) {
              clearInterval(t)
              try {
                c.enqueue(sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }))
                c.enqueue(enc.encode('data: [DONE]\n\n'))
                c.close()
              } catch {}
              closed = true
            }
          }, 100)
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

test('a queued message is still waiting after the page is refreshed', async () => {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.send, null, { timeout: 30_000 })
  await page.waitForTimeout(3000)
  await page.evaluate(() => {
    window.zod.startChat()
    window.zod.send('hello there')
  })
  await page.waitForTimeout(3000)
  const sel = await page.evaluate(() => window.zod['st'].sel)
  await page.evaluate(() => window.zod.send('second message while busy'))
  // no wait here: a refresh right after queueing must not lose it
  await page.waitForTimeout(200)
  const before = await page.evaluate(() => ({ queues: window.zod['st'].queues, busy: window.zod['st'].busy }))
  expect(before.busy).toBe(true)
  expect(before.queues[sel]?.length).toBe(1)
  await page.reload()
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.send, null, { timeout: 30_000 })
  await page.waitForTimeout(1500)
  const after = await page.evaluate(() => ({ sel: window.zod['st'].sel, queues: window.zod['st'].queues }))
  expect(after.sel).not.toBe(sel) // a refresh opens Home, a new chat
  expect(after.queues[sel]?.length).toBe(1) // and its waiting message is still there
  expect(after.queues[sel][0].t).toBe('second message while busy')
  await page.close()
}, 90_000)
