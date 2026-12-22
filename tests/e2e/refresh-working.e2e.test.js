// A refresh while the agent is working: the chat comes back with its messages (the reply so far), its Details panel open, and the reply goes on arriving. Real Chrome, throwaway server, a fake streaming provider.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19800 + Math.floor(Math.random() * 15)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, provider, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-working-'))
  const enc = new TextEncoder()
  const sse = (o) => enc.encode(`data: ${JSON.stringify(o)}\n\n`)
  provider = Bun.serve({
    port: 0,
    fetch: async (req) => {
      if (new URL(req.url).pathname.endsWith('/models')) return Response.json({ data: [{ id: 'fake/model' }] })
      const stream = new ReadableStream({
        start(c) {
          let i = 0
          const t = setInterval(() => {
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
            if (i > 120) {
              clearInterval(t)
              try {
                c.enqueue(sse({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }))
                c.enqueue(enc.encode('data: [DONE]\n\n'))
                c.close()
              } catch {}
            }
          }, 150)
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

const state = (page) =>
  page.evaluate(() => {
    const st = window.zod['st']
    const l = st.msgs[st.sel] || []
    return {
      sel: st.sel,
      n: l.length,
      len: l.map((m) => String(m.t || '').length),
      right: st.right,
      tab: st.tab,
      busy: st.busy,
      view: st.view,
      streaming: l.length ? !!l[l.length - 1].streaming : false,
      running: window.zod.runningIds ? window.zod.runningIds() : [],
    }
  })

test('a refresh while the agent is working shows the messages, and the reply goes on', async () => {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.send, null, { timeout: 30_000 })
  await page.waitForTimeout(3000)
  await page.evaluate(() => {
    window.zod.startChat()
    window.zod.send('hello there')
  })
  await page.waitForTimeout(3000)
  const before = await state(page)
  expect(before.n).toBe(2)
  expect(before.busy).toBe(true)
  await page.reload()
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.send, null, { timeout: 30_000 })
  await page.waitForTimeout(1200)
  const home = (await state(page)).sel
  expect(home).not.toBe(before.sel) // a refresh opens Home, a new chat, not the one that was open
  await page.evaluate((id) => window.zod.click(`r${id}`), before.sel) // open the chat again: its row in the sidebar
  await page.waitForTimeout(600)
  const after = await state(page)
  expect(after.sel).toBe(before.sel) // the same chat, opened again: its messages and the run are still there
  expect(after.n).toBe(2) // its messages are shown at once (not an empty chat)
  expect(after.len[0]).toBeGreaterThan(0)
  expect(after.len[1]).toBeGreaterThan(20)
  expect(after.busy).toBe(true)
  // the reply shown is still being written: the blinking cursor and the working mark are not lost by the refresh
  expect(after.streaming).toBe(true)
  expect(after.running.includes(before.sel)).toBe(true) // the sidebar's spinner, and the composer's mark, read this list
  // the reply goes on arriving after the refresh
  await page.waitForTimeout(1500)
  const later = await state(page)
  expect(later.len[1]).toBeGreaterThan(after.len[1])
  await page.close()
}, 120_000)

test('a page that loaded while a run was already going gets the working marks when the stream opens (its first /api/running fails)', async () => {
  // the reported case: after a refresh the sidebar spinner, the chat's working mark and the streaming cursor were gone and never came back,
  // because the page's one /api/running failed (the hub was not answering yet) and nothing asked again until the stream dropped
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.send, null, { timeout: 30_000 })
  await page.waitForTimeout(3000)
  await page.evaluate(() => {
    window.zod.startChat()
    window.zod.send('hello there')
  })
  await page.waitForTimeout(3000)
  const sel = await page.evaluate(() => window.zod['st'].sel)
  await page.route('**/api/running', (route) => route.abort(), { times: 1 }) // the refresh's first ask fails
  await page.reload()
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.send, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  const home = (await state(page)).sel
  expect(home).not.toBe(sel) // a refresh opens Home, a new chat, not the one that was open
  await page.evaluate((id) => window.zod.click(`r${id}`), sel) // open the chat again: its row in the sidebar
  await page.waitForTimeout(600)
  const after = await state(page)
  expect(after.running.includes(sel)).toBe(true) // the sidebar's spinner and the composer's mark come back
  expect(after.busy).toBe(true)
  expect(after.streaming).toBe(true) // the reply is still shown as being written
  await page.close()
}, 120_000)
