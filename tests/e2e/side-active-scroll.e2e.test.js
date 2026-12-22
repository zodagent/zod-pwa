// A chat being answered is listed at the top of the sidebar (Active), and while it is being answered the chat view stays with the streaming reply (in the middle of the chat) until the person scrolls away by hand; then it stays where they put it. Real Chrome, throwaway server.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19600 + Math.floor(Math.random() * 300)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-active-'))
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

test('a chat being answered is listed at the top of the sidebar, and the view stays with a streaming reply until scrolled by hand', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)))
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  const sideIds = () => page.evaluate(() => window.zod['st'].sideRows.map((r) => r.id))
  // two chats: the older one is the one being answered
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    window.zod.sayUser('first chat')
    window.zod.say('first reply')
  })
  await page.waitForTimeout(300)
  const first = await page.evaluate(() => window.zod['st'].sel)
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    window.zod.sayUser('second chat')
    window.zod.say('second reply')
  })
  await page.waitForFunction(() => window.zod['st'].sideRows.length > 1, null, { timeout: 8000 }) // the rows are drawn
  const before = await sideIds()
  expect(before[0]).not.toBe(first) // newest chat first in its folder
  // the server says the older chat is being answered now
  await page.evaluate((id) => {
    window.zod.setRunning([id])
    window.zod.redraw()
  }, first)
  await page.waitForFunction((id) => window.zod['st'].sideRows[0]?.id === id, first, { timeout: 8000 }) // it moves to the top
  const after = await sideIds()
  expect(after[0]).toBe(first) // it sits at the top under "Active", whatever folder it is in
  expect(after.filter((id) => id === first).length).toBe(2) // and it stays in its own folder too (in place further down the list)
  await page.evaluate(() => window.zod.setRunning([]))

  // the view stays with a long reply while the chat is being answered, even after a scroll up
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    const NL = String.fromCharCode(10)
    const lines = Array.from(
      { length: 120 },
      (_, i) => `Paragraph ${i}: a long reply that keeps arriving, line after line.`,
    ).join(NL + NL)
    window.zod.sayUser('stream this please')
    window.zod.say(lines)
    window.zod.setBusy(true)
  })
  await page.waitForTimeout(1200)
  const s1 = await page.evaluate(() => {
    const st = window.zod['st']
    return { chatSc: Math.round(st.chatSc), chatMax: Math.round(st.chatMax), stick: st.stick }
  })
  expect(s1.chatMax).toBeGreaterThan(300)
  expect(Math.abs(s1.chatSc - s1.chatMax)).toBeLessThan(2) // at the bottom: where the reply is streaming
  await page.evaluate(() => {
    const st = window.zod['st']
    st.chatSc = Math.max(0, st.chatMax - 400) // the person scrolls up to read something earlier
    st.stick = false
    window.zod.redraw()
  })
  // the person scrolled up to read: it stays where they put it, even while the reply is still streaming
  await page.waitForTimeout(600)
  const s2 = await page.evaluate(() => {
    const st = window.zod['st']
    return { chatSc: Math.round(st.chatSc), chatMax: Math.round(st.chatMax), stick: st.stick }
  })
  expect(s2.stick).toBe(false)
  expect(Math.abs(s2.chatMax - 400 - s2.chatSc)).toBeLessThan(4)
  // and the Latest chip brings it back to what is streaming (the middle of the chat while an answer comes)
  await page.evaluate(() => {
    const st = window.zod['st']
    st.stick = true
    st.chatSc = Infinity
    window.zod.redraw()
  })
  await page.waitForTimeout(800)
  const s2b = await page.evaluate(() => {
    const st = window.zod['st']
    return { chatSc: Math.round(st.chatSc), chatMax: Math.round(st.chatMax), stick: st.stick }
  })
  expect(s2b.stick).toBe(true)
  expect(Math.abs(s2b.chatSc - s2b.chatMax)).toBeLessThan(2)
  // once the answer is done, a scroll up is the person's: it stays where they put it
  await page.evaluate(() => {
    const st = window.zod['st']
    window.zod.setBusy(false)
    st.chatSc = 100
    st.stick = false
    window.zod.redraw()
  })
  await page.waitForTimeout(600)
  const s3 = await page.evaluate(() => {
    const st = window.zod['st']
    return { chatSc: Math.round(st.chatSc), stick: st.stick }
  })
  expect(s3.stick).toBe(false)
  expect(s3.chatSc).toBe(100)
  expect(errors).toEqual([])
}, 90_000)

test('the message navigator is not shown in phone mode (a narrow window)', async () => {
  const page = await browser.newPage({ viewport: { width: 420, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 160)))
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    const NL = String.fromCharCode(10)
    const lines = Array.from(
      { length: 60 },
      (_, i) => `Message ${i}: a long text so the chat scrolls and the navigator would have ticks.`,
    ).join(NL + NL)
    window.zod.sayUser('hello')
    window.zod.say(lines)
  })
  await page.waitForTimeout(400)
  await page.evaluate(() => {
    window.zod.sayUser('second question')
    window.zod.say('reply two')
  })
  await page.waitForTimeout(500)
  const r = await page.evaluate(() => ({
    gut: window.zod['st'].gut,
    navItems: window.zod['st'].navItems.length,
    navHit: window.zod.ids().includes('nav'),
  }))
  expect(r.navItems).toBeGreaterThanOrEqual(3) // enough messages for the navigator to show on a wide screen
  expect(r.gut).toBe(0) // but not on a phone
  expect(r.navHit).toBe(false)
  expect(errors).toEqual([])
  await page.close()
}, 60_000)
