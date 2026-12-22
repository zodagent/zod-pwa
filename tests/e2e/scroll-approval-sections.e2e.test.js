// While an answer streams, the words being written sit in the middle of the chat and the person can scroll away by hand; an approval card
// is scrolled into view when it appears; the Expand tool sections setting opens the folded tool list and the many-calls summary line.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19900 + Math.floor(Math.random() * 300)
const BASE = `http://127.0.0.1:${PORT}`
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-scroll-'))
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

const view = (page) =>
  page.evaluate(() => {
    const st = window.zod['st']
    return {
      chatSc: Math.round(st.chatSc),
      chatMax: Math.round(st.chatMax),
      stick: st.stick,
      total: st.chatTotal,
      vis: st.chatVis,
    }
  })

test('a streaming reply sits in the middle of the chat, and a scroll up stays where the person put it', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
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
      { length: 120 },
      (_, i) => `Paragraph ${i}: a long reply that keeps arriving, line after line.`,
    ).join(NL + NL)
    window.zod.sayUser('stream this please')
    window.zod.say(lines)
    window.zod.setBusy(true)
  })
  await page.waitForTimeout(1200)
  const s = await view(page)
  expect(s.stick).toBe(true)
  expect(Math.abs(s.chatSc - s.chatMax)).toBeLessThan(2)
  // the end of the reply (content bottom) is drawn at the middle of the visible chat, not at its bottom
  const mid = (s.vis[0] + s.vis[1]) / 2
  const bottomOnScreen = s.vis[0] + 29 + s.total - s.chatSc
  expect(Math.abs(bottomOnScreen - mid)).toBeLessThan(3)
  // scroll away by hand while it is still streaming: it stays there
  await page.evaluate(() => {
    const st = window.zod['st']
    st.chatSc = Math.max(0, st.chatMax - 300)
    st.stick = false
    window.zod.redraw()
  })
  await page.waitForTimeout(600)
  const s2 = await view(page)
  expect(s2.stick).toBe(false)
  expect(Math.abs(s2.chatMax - 300 - s2.chatSc)).toBeLessThan(4)
  // Latest brings it back to the stream
  await page.evaluate(() => {
    const st = window.zod['st']
    st.stick = true
    st.chatSc = Infinity
    window.zod.redraw()
  })
  await page.waitForTimeout(800)
  const s3 = await view(page)
  expect(s3.stick).toBe(true)
  expect(Math.abs(s3.chatSc - s3.chatMax)).toBeLessThan(2)
  expect(errors).toEqual([])
  await page.close()
}, 60_000)

test('an approval card that appears is scrolled into view', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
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
  // put the view far from the end first, so the card has to be brought into view
  await page.evaluate(() => {
    const st = window.zod['st']
    st.chatSc = 0
    st.stick = false
    window.zod.redraw()
  })
  await page.waitForTimeout(400)
  // an approval arrives on the reply (as the confirm event leaves it); the chat is being answered, so the card stays pending
  await page.evaluate(() => {
    const st = window.zod['st']
    window.zod.setRunning([st.sel])
    const list = st.msgs[st.sel]
    const last = list[list.length - 1]
    last.approval = { id: 'ap-test-1', text: 'Run a command on this computer', state: 'pending', choices: null }
    window.zod.redraw()
  })
  await page.waitForTimeout(1500)
  const r = await page.evaluate(() => {
    const st = window.zod['st']
    const b = window.zod.box('ap-test-1b0') // the Allow button of the card
    return { seen: st.seenApproval, stick: st.stick, box: b, vis: st.chatVis }
  })
  expect(r.seen).toBe('ap-test-1')
  expect(r.box).not.toBeNull() // the card (its Allow button) is on the page
  // and it is inside the visible chat: between the top of the chat and the composer
  expect(r.box.y).toBeGreaterThan(r.vis[0])
  expect(r.box.y + r.box.h).toBeLessThan(r.vis[1])
  await page.close()
}, 60_000)

test('the Expand tool sections setting opens the folded tool list and the many-calls line', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(300)
  const many = () =>
    page.evaluate(() => {
      const st = window.zod['st']
      st.msgs[st.sel] = []
      window.zod.sayUser('many calls')
      window.zod.say('Reply after many calls.', {
        tools: Array.from({ length: 40 }, (_, i) => ({ name: 'terminal_run', args: { command: `echo ${i}` }, at: 1 })),
      })
      window.zod.redraw()
    })
  await many()
  await page.waitForTimeout(400)
  const closed = await page.evaluate(() => {
    const ids = window.zod.ids()
    return { manyHit: ids.some((id) => id.endsWith(':many')), calls: ids.filter((id) => id.includes('tc')).length }
  })
  expect(closed.manyHit).toBe(true) // the one summary line is there when the setting is off
  await page.evaluate(() => {
    const st = window.zod['st']
    st.settings.expandSections = true
    st.toolOpen = {}
    window.zod.redraw()
  })
  await many()
  await page.waitForTimeout(400)
  const open = await page.evaluate(() => window.zod.ids().filter((id) => id.includes('tc')).length)
  expect(closed.calls).toBe(0) // folded: just the one summary line, no call panels
  expect(open).toBeGreaterThan(0) // the calls themselves are drawn when the setting is on
  await page.evaluate(() => {
    window.zod['st'].settings.expandSections = false
  })
  await page.close()
}, 60_000)

test('a streamed reply draws one typing cursor, not one after every paragraph', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    const NL = String.fromCharCode(10)
    const text = [
      'One: a first paragraph of the reply.',
      'Two: a second paragraph of the reply.',
      'Three: a third paragraph of the reply.',
      'Four: a fourth paragraph of the reply.',
    ].join(NL + NL)
    window.zod.sayUser('work with tools in between')
    window.zod.say(text, {
      tools: [1, 2, 3].map((i) => ({
        name: 'terminal_run',
        args: { command: `echo ${i}` },
        at: i * 18,
        status: 'success',
        result: 'ok',
      })),
    })
    // still arriving: the words are all there (as if typed out) and the bar says it is being answered
    const list = window.zod['st'].msgs[window.zod['st'].sel]
    const last = list[list.length - 1]
    last.streaming = true
    window.zod.setBusy(true)
  })
  await page.waitForTimeout(1500)
  const n = await page.evaluate(() => window.zod.caretDraws())
  // one cursor per drawing pass (the measuring pass and the drawn one), not one after each of the paragraphs split by the tool calls
  expect(n).toBeLessThanOrEqual(4)
  await page.close()
}, 60_000)

test('tool calls are collapsed by default; the reply list, then the call, open on a click', async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    window.zod.sayUser('run a command')
    window.zod.say('Done.', {
      tools: [
        { name: 'terminal_run', status: 'success', durationMs: 20, args: { command: 'echo hello' }, result: 'hello' },
        {
          name: 'files_read',
          status: 'success',
          durationMs: 20,
          args: { path: '/tmp/a.txt' },
          result: Array.from({ length: 40 }, (_, i) => `line ${i}`).join('\n'),
        },
      ],
    })
    window.zod.redraw()
  })
  await page.waitForTimeout(600)
  const ids0 = await page.evaluate(() => window.zod.ids())
  // folded: the reply's list is one summary line and no call row is drawn yet (let alone its body)
  expect(ids0.some((i) => /tc\d+m$/.test(i))).toBe(false)
  expect(ids0.some((i) => /tc\d+$/.test(i))).toBe(false)
  const listId = ids0.find((i) => /st$/.test(i) && i.startsWith('a:'))
  expect(listId).toBeTruthy()
  await page.evaluate((i) => window.zod.click(i), listId)
  await page.waitForTimeout(600)
  const ids1 = await page.evaluate(() => window.zod.ids())
  // now the two call rows show (folded): no body, no Show more under them
  expect(ids1.some((i) => /tc\d+$/.test(i))).toBe(true)
  expect(ids1.some((i) => /tc\d+m$/.test(i))).toBe(false)
  // a click on the read call opens it, and its long result gets Show more
  const row = ids1.find((i) => /tc1$/.test(i))
  await page.evaluate((i) => window.zod.click(i), row)
  await page.waitForTimeout(600)
  const ids2 = await page.evaluate(() => window.zod.ids())
  expect(ids2.some((i) => /tc1m$/.test(i))).toBe(true)
  await page.close()
}, 60_000)

test("the calls written between a reply's words are one folded line, and a click opens them", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    window.zod.sayUser('run two commands')
    window.zod.say('First I check things. Then I answer.', {
      tools: [
        { name: 'terminal_run', status: 'success', durationMs: 20, args: { command: 'echo a' }, result: 'a', at: 5 },
        { name: 'terminal_run', status: 'success', durationMs: 20, args: { command: 'echo b' }, result: 'b', at: 5 },
      ],
    })
    window.zod.redraw()
  })
  await page.waitForTimeout(600)
  const ids0 = await page.evaluate(() => window.zod.ids())
  // folded: one line for the group of calls, no call rows
  const line = ids0.find((i) => /tg0$/.test(i))
  expect(line).toBeTruthy()
  expect(ids0.some((i) => /tc0\d$/.test(i))).toBe(false)
  await page.evaluate((i) => window.zod.click(i), line)
  await page.waitForTimeout(600)
  const ids1 = await page.evaluate(() => window.zod.ids())
  expect(ids1.some((i) => /tc00$/.test(i))).toBe(true) // now the two call rows show (each still folded)
  // a row opens to its code/result on a click, and a second click folds it again
  expect(ids1.some((i) => /tc00cp$/.test(i))).toBe(false)
  await page.evaluate(
    (i) => window.zod.click(i),
    ids1.find((i) => /tc00$/.test(i)),
  )
  await page.waitForTimeout(600)
  expect(await page.evaluate(() => window.zod.ids().some((i) => /tc00cp$/.test(i)))).toBe(true) // open: its body (with the copy button)
  await page.evaluate(
    (i) => window.zod.click(i),
    ids1.find((i) => /tc00$/.test(i)),
  )
  await page.waitForTimeout(600)
  expect(await page.evaluate(() => window.zod.ids().some((i) => /tc00cp$/.test(i)))).toBe(false) // folded again
  await page.evaluate((i) => window.zod.click(i), line)
  await page.waitForTimeout(600)
  const ids2 = await page.evaluate(() => window.zod.ids())
  expect(ids2.some((i) => /tc00$/.test(i))).toBe(false) // a second click folds them again
  await page.close()
}, 60_000)

test("a long session's summary line stays after it is opened, so the list can be folded again", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`${BASE}/`)
  await page.waitForFunction(() => typeof window.zod === 'object' && window.zod.say, null, { timeout: 30_000 })
  await page.waitForTimeout(4000)
  await page.evaluate(() => window.zod.startChat())
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    window.zod.sayUser('many calls')
    window.zod.say('Reply text.', {
      tools: Array.from({ length: 30 }, (_, i) => ({
        name: 'terminal_run',
        status: 'success',
        args: { command: `echo ${i}` },
        result: 'ok',
        at: 1,
      })),
    })
    window.zod.redraw()
  })
  await page.waitForTimeout(800)
  const line = await page.evaluate(() => window.zod.ids().find((i) => i.endsWith(':many')))
  expect(line).toBeTruthy()
  const click = async () => {
    await page.evaluate((i) => window.zod.click(i), line)
    await page.waitForTimeout(600)
  }
  const rows = () => page.evaluate(() => window.zod.ids().filter((i) => /tc\d+$/.test(i)).length)
  await click()
  expect(await rows()).toBeGreaterThan(0) // Show opens the panels
  await page.waitForTimeout(1200) // it scrolls to the end: the line is there
  expect(await page.evaluate((i) => !!window.zod.box(i), line)).toBe(true) // the line is still there (now Hide)
  await click()
  expect(await rows()).toBe(0) // Hide folds them again
  await page.close()
}, 60_000)
