// A background task that is still running shows a braille loader beside its name in the Context panel (it turns while the task runs). Real Chrome, throwaway server.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19820 + Math.floor(Math.random() * 15)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-bg-'))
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

test("a chat's background tasks are rows in its Context answer: a running one has Stop, a finished one and another chat's have none", async () => {
  const page = await browser.newPage({ viewport: { width: 1500, height: 2600 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.setTerm, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  // the chat of this test lives only on the page, so all of it is done inside the page at once, before the list of chats is read again
  const seen = await page.evaluate(async () => {
    const z = window.zod,
      wait = (ms) => new Promise((r) => setTimeout(r, ms)),
      until = async (f) => {
        for (let i = 0; i < 80; i++) {
          if (f()) return true
          await wait(50)
        }
        return false
      }
    const find = () => z.ids().find((i) => /:layers$/.test(i))
    // while the page is still reading the list of chats it may drop a chat that is only on the page: start again until one stays
    let found = false
    for (let k = 0; k < 6 && !found; k++) {
      z.startChat()
      await wait(300)
      z.say('Here is a reply.') // a message has its action bar, with the Context button
      found = await until(find)
    }
    if (!found) return { error: 'no Context button', view: z.st.view, ids: z.ids().slice(0, 30) }
    z.click(find())
    await wait(300)
    const sel = z.st.sel
    const look = async (term) => {
      for (let i = 0; i < 20; i++) {
        z.setTerm(term)
        await wait(60)
        if (z.ids().includes('cxb0_0')) return true
      }
      return false
    }
    const stopOf = async (term) => {
      for (let i = 0; i < 40; i++) {
        z.setTerm(term)
        await wait(50)
        if (!z.ids().includes('cxb0_0')) return false
      }
      return true
    }
    const p = (o) => ({ processes: [{ id: 'p', name: 'bun test', seconds: 5, ...o }] })
    return {
      running: await look(p({ running: true, chat: sel })),
      other: await stopOf(p({ running: true, chat: 'some-other-chat' })),
      done: await stopOf(p({ running: false, code: 0, chat: sel })),
    }
  })
  // a running task of this chat has a Stop button in its row (cxb<row>_<button>); another chat's, and a finished one, have none
  expect(seen).toEqual({ running: true, other: false, done: false })
  await page.close()
}, 90_000)
