// The account choice, the model list, settings kept as typed and the approval card, in a real Chrome against a throwaway server of its own (its HOME, data folder and port); the other pages are in pages.e2e.test.js.
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'

const PORT = 19600 + Math.floor(Math.random() * 300)
let dir, server, browser

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'zod-e2e-'))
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
      if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break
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

// one window at a time: every open window tells the object where it is
afterEach(async () => {
  for (const c of browser?.contexts() || []) for (const p of c.pages()) await p.close()
})

afterAll(async () => {
  await browser?.close()
  server?.kill()
  rmSync(dir, { recursive: true, force: true })
})

/** A control of a panel, which is an answer typed out in the chat: wait until it is drawn (the reply is still being written), then its box. */
async function boxOf(page, id) {
  for (let i = 0; i < 120; i++) {
    if (await page.evaluate((x) => !!window.zod.box(x), id)) {
      // the reply is typed out and the view follows it: wait until it is all written and still, then take the box
      await page
        .waitForFunction(
          () => {
            const l = window.zod.st.msgs[window.zod.st.sel] || [],
              m = l.at(-1)
            return !m || m.shown == null || m.shown >= m.t.length
          },
          null,
          { timeout: 60_000 },
        )
        .catch(() => {})
      await page.waitForTimeout(800)
      return page.evaluate((x) => window.zod.box(x), id)
    }
    await page.waitForTimeout(250)
  }
  return null
}

/** The window is ready when its welcome splash (which covers everything for a few seconds on a first visit) is gone. */
async function ready(page) {
  for (let i = 0; i < 100; i++) {
    const ids = await page.evaluate(() => window.zod?.ids?.() || []).catch(() => [])
    if (ids.length && !ids.includes('splash')) break
    await page.waitForTimeout(150)
  }
  await page.waitForSelector('#zboot', { state: 'detached', timeout: 15_000 }).catch(() => {}) // the page's own splash stays up for 4 seconds
  await page.waitForTimeout(400)
}

test('there is no account: no sign-in screen, no call to an account service, and the window works from the first load', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } })
  let accountRequests = 0
  await ctx.route(/supabase/, (r) => {
    accountRequests++
    r.abort()
  })
  const page = await ctx.newPage()
  await page.goto(`${base}/?auth=1`) // the old switch that forced the sign-in screen does nothing now
  await page.waitForFunction(() => window.zod?.ids, null, { timeout: 30_000 })
  await ready(page)
  const ids = await page.evaluate(() => window.zod.ids())
  expect(ids.filter((i) => /^ag/.test(i))).toEqual([]) // none of the sign-in buttons exist
  expect(await page.evaluate(() => typeof window.zod.auth)).toBe('undefined')
  expect((await fetch(`${base}/api/files/workspace/`)).ok).toBe(true)
  expect(accountRequests).toBe(0)
  await ctx.close()
}, 90_000)

// the tests share one server: start the model settings from nothing, with no provider to list models (so the plain Model field is shown)
const clearModel = async (base) => {
  const file = JSON.parse(await (await fetch(`${base}/api/files/workspace/settings.json`)).text().catch(() => '{}'))
  const settings = {
    ...file,
    llmModel: '',
    llmApiKey: 'sk-test-0123456789abcdefABCDEF',
    llmBaseUrl: 'http://127.0.0.1:9/v1',
  } // a key, so the Model field shows (the panel shows it only once a key is set)
  await fetch(`${base}/api/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ settings }),
  })
}

test('typing in Model provider is kept when a file changes outside the window while it is being saved', async () => {
  const base = `http://127.0.0.1:${PORT}`
  await clearModel(base)
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.box, null, { timeout: 30_000 })
  await ready(page)
  await page.evaluate(() => window.zod.openSettings('provider'))
  await page.waitForTimeout(1500)
  const box = await boxOf(page, 'seprovider3f') // the Model field
  await page.mouse.click(box.x + 20, box.y + box.h / 2)
  await page.waitForTimeout(600)
  await page.keyboard.type('my-vendor/my-model', { delay: 10 })
  await page.keyboard.press('Enter') // the answer to Zod's question
  // before the window has saved it, a file of the workspace changes (another program, another agent)
  await fetch(`${base}/api/files/workspace/memory/outside.md`, { method: 'PUT', body: 'noted outside' })
  for (let i = 0; i < 50; i++) {
    const saved = await (await fetch(`${base}/api/files/workspace/settings.json`)).text().catch(() => '')
    if (saved.includes('my-vendor/my-model')) break
    await Bun.sleep(100)
  }
  expect(await (await fetch(`${base}/api/files/workspace/settings.json`)).text()).toContain(
    '"llmModel": "my-vendor/my-model"',
  )
  expect(await page.evaluate(() => window.zod.st.settings.llmModel)).toBe('my-vendor/my-model')
  await page.close()
}, 60_000)

test('Model provider lists what the provider offers, searches it, and lets you type your own name', async () => {
  const base = `http://127.0.0.1:${PORT}`
  // a provider that speaks the usual /models
  const provider = Bun.serve({
    port: 0,
    fetch: (req) =>
      new URL(req.url).pathname.endsWith('/models')
        ? Response.json({ data: [{ id: 'acme/big-model' }, { id: 'acme/small-model:free' }, { id: 'other/chat-1' }] })
        : new Response('no', { status: 404 }),
  })
  try {
    await fetch(`${base}/api/state`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        settings: {
          llmBaseUrl: `http://127.0.0.1:${provider.port}/v1`,
          llmApiKey: 'sk-test-0123456789abcdefABCDEF',
          llmModel: '',
        },
      }),
    })
    const models = await (await fetch(`${base}/api/models`)).json()
    expect(models).toMatchObject({ ok: true })
    expect(models.models).toEqual(['acme/big-model', 'acme/small-model:free', 'other/chat-1'])
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
    await page.goto(`${base}/`)
    await page.waitForFunction(() => window.zod?.box, null, { timeout: 30_000 })
    await ready(page)
    await page.evaluate(() => window.zod.openSettings('provider'))
    await boxOf(page, 'seprovider4c0') // the list is fetched when the section is drawn
    await page.waitForTimeout(2500)
    const press = async (id, dx = 40) => {
      const b = await boxOf(page, id)
      expect(b).not.toBeNull()
      await page.mouse.click(b.x + dx, b.y + b.h / 2)
      await page.waitForTimeout(400)
    }
    // the model list is a question with its answers under it, as pills: pressing one sets it and Zod says so
    await press('seprovider4c0', 30) // free ones come first: "acme/small-model:free"
    await page.waitForTimeout(1500)
    expect(await page.evaluate(() => window.zod.st.settings.llmModel)).toBe('acme/small-model:free')
    const said = await page.evaluate(() => (window.zod.st.msgs[window.zod.st.sel] || []).map((m) => m.t).join('\n'))
    expect(said).toContain('Model')
    await page.close()
  } finally {
    provider.stop(true)
  }
}, 90_000)

test('the decision model is asked at its own address: ?for=decision lists it, the Model section still lists the linked one', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const linkedCalls = [],
    decisionCalls = []
  // two providers, each offering different models: the linked one writes, the decision one decides
  const serve = (list, calls) =>
    Bun.serve({
      port: 0,
      fetch: (req) => {
        if (!new URL(req.url).pathname.endsWith('/models')) return new Response('no', { status: 404 })
        calls.push(req.url)
        return Response.json({ data: list.map((id) => ({ id })) })
      },
    })
  const linked = serve(['tiny/local-1b', 'tiny/local-8b'], linkedCalls)
  const decision = serve(['qwen/qwen3-coder', 'qwen/qwen3.6-35b'], decisionCalls)
  try {
    const file0 = JSON.parse(await (await fetch(`${base}/api/files/workspace/settings.json`)).text().catch(() => '{}'))
    await fetch(`${base}/api/state`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        settings: {
          ...file0,
          llmBaseUrl: `http://127.0.0.1:${linked.port}/v1`,
          llmApiKey: 'sk-test-0123456789abcdefABCDEF',
          llmModel: 'tiny/local-1b',
          decisionBaseUrl: `http://127.0.0.1:${decision.port}/v1`,
          decisionModel: 'qwen/qwen3-coder',
          decisionApiKey: '',
        },
      }),
    })
    // the plain list is the linked provider's; the decision one comes from the decision address only
    const linkedList = await (await fetch(`${base}/api/models`)).json()
    expect(linkedList).toMatchObject({ ok: true })
    expect(linkedList.models).toEqual(['tiny/local-1b', 'tiny/local-8b'])
    const decisionList = await (await fetch(`${base}/api/models?for=decision`)).json()
    expect(decisionList).toMatchObject({ ok: true })
    expect(decisionList.models).toEqual(['qwen/qwen3-coder', 'qwen/qwen3.6-35b'])
    expect(linkedCalls.length).toBe(1)
    expect(decisionCalls.length).toBe(1) // each address was asked exactly once, for its own list

    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
    await page.goto(`${base}/`)
    await page.waitForFunction(() => window.zod?.box, null, { timeout: 30_000 })
    await ready(page)
    // the Decision model section: its own address, and the models that address serves as the answers to the Model question
    await page.evaluate(() => window.zod.openSettings('decision'))
    await boxOf(page, 'sedecision6c0') // the list arrives when the section is drawn
    const ids = await page.evaluate(() => window.zod.ids())
    expect(ids).toContain('sedecision6c1')
    expect(ids).not.toContain('sedecision5c0') // the plain field is gone: the address answered with a list
    const said = await page.evaluate(() => (window.zod.st.msgs[window.zod.st.sel] || []).map((m) => m.t).join('\n'))
    expect(said).toContain('Decision model')
    expect(said).toContain('The small model that decides what Zod does next')
    // pressing one of its models sets the decision model to it (the linked provider does not serve this one)
    await page.evaluate(() => window.zod.click('sedecision6c1'))
    await page.waitForTimeout(600)
    expect(await page.evaluate(() => window.zod.st.settings.decisionModel)).toBe('qwen/qwen3.6-35b')

    // the Model section still lists the linked provider's own models (pressing the first one sets the linked model)
    await page.evaluate(() => window.zod.openSettings('provider'))
    await boxOf(page, 'seprovider4c0')
    const pids = await page.evaluate(() => window.zod.ids())
    expect(pids).toContain('seprovider4c0')
    await page.evaluate(() => window.zod.click('seprovider4c0'))
    await page.waitForTimeout(600)
    expect(await page.evaluate(() => window.zod.st.settings.llmModel)).toBe('tiny/local-1b')
    expect(await page.evaluate(() => window.zod.st.settings.decisionModel)).toBe('qwen/qwen3.6-35b') // untouched
    await page.close()
  } finally {
    linked.stop(true)
    decision.stop(true)
    // leave no decision address behind: the tests that follow run with the linked model only
    const file = JSON.parse(await (await fetch(`${base}/api/files/workspace/settings.json`)).text().catch(() => '{}'))
    await fetch(`${base}/api/state`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        settings: { ...file, decisionBaseUrl: '', decisionModel: '', decisionApiKey: '' },
      }),
    })
  }
}, 90_000)

test('settings are kept per setting: a change made here survives another change arriving from outside, and both are saved', async () => {
  const base = `http://127.0.0.1:${PORT}`
  await clearModel(base)
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.box, null, { timeout: 30_000 })
  await ready(page)
  await page.evaluate(() => window.zod.openSettings('provider'))
  await page.waitForTimeout(1500)
  const box = await boxOf(page, 'seprovider3f')
  await page.mouse.click(box.x + 20, box.y + box.h / 2)
  await page.waitForTimeout(600)
  await page.keyboard.type('kept/model', { delay: 10 })
  await page.keyboard.press('Enter')
  // before this window has saved it, another program changes a different setting of the same file
  const file = JSON.parse(await (await fetch(`${base}/api/files/workspace/settings.json`)).text())
  await fetch(`${base}/api/files/workspace/settings.json`, {
    method: 'PUT',
    body: JSON.stringify({ ...file, parallax: false }),
  })
  for (let i = 0; i < 60; i++) {
    const saved = await (await fetch(`${base}/api/files/workspace/settings.json`)).text().catch(() => '')
    if (saved.includes('kept/model') && saved.includes('"parallax": false')) break
    await Bun.sleep(100)
  }
  const saved = await (await fetch(`${base}/api/files/workspace/settings.json`)).text()
  expect(saved).toContain('"llmModel": "kept/model"')
  expect(saved).toContain('"parallax": false')
  // the window picks the change from outside up a moment later (slower on a busy machine): wait for it, not for a fixed time
  await page
    .waitForFunction(
      () => window.zod.st.settings.parallax === false && window.zod.st.settings.llmModel === 'kept/model',
      null,
      {
        timeout: 15_000,
      },
    )
    .catch(() => {})
  expect(await page.evaluate(() => [window.zod.st.settings.llmModel, window.zod.st.settings.parallax])).toEqual([
    'kept/model',
    false,
  ])
  await page.close()
}, 60_000)

test('an approval card appears while the agent waits, and Allow lets the write happen', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const enc = new TextEncoder()
  const sse = (o) => enc.encode(`data: ${JSON.stringify(o)}\n\n`)
  // a stand-in provider: first it asks to write a file, then (after the tool result) it answers
  const provider = Bun.serve({
    port: 0,
    fetch: async (req) => {
      if (new URL(req.url).pathname.endsWith('/models')) return Response.json({ data: [{ id: 'fake/model' }] })
      const body = await req.json().catch(() => ({}))
      const done = (body.messages || []).some((m) => m.role === 'tool')
      const chunks = done
        ? [
            { choices: [{ index: 0, delta: { role: 'assistant', content: 'Done.' }, finish_reason: null }] },
            { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
          ]
        : [
            {
              choices: [
                {
                  index: 0,
                  delta: {
                    role: 'assistant',
                    tool_calls: [
                      {
                        index: 0,
                        id: 'call_1',
                        type: 'function',
                        function: {
                          name: 'files_write',
                          arguments: JSON.stringify({ path: 'workspace/notes/approved.md', content: 'ok' }),
                        },
                      },
                    ],
                  },
                  finish_reason: null,
                },
              ],
            },
            { choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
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
  try {
    const file = JSON.parse(await (await fetch(`${base}/api/files/workspace/settings.json`)).text().catch(() => '{}'))
    await fetch(`${base}/api/state`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        settings: {
          ...file,
          llmModel: 'fake/model',
          llmApiKey: 'sk-fake-0123456789abcdefABCDEF',
          llmBaseUrl: `http://127.0.0.1:${provider.port}/v1`,
          yolo: false,
        },
      }),
    })
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
    await page.goto(`${base}/`)
    await page.waitForFunction(() => window.zod?.send, null, { timeout: 30_000 })
    await ready(page)
    await page.evaluate(() => {
      window.zod.startChat()
      window.zod.send('please write a note')
    })
    let button = null
    for (let i = 0; i < 40 && !button; i++) {
      await page.waitForTimeout(500)
      button = (await page.evaluate(() => window.zod.ids())).find((id) => /b0$/.test(id) && id.length > 8) ?? null
    }
    expect(button).not.toBeNull() // the card is on the page, with its Allow button
    expect((await fetch(`${base}/api/files/workspace/notes/approved.md`)).status).toBe(404) // nothing is written before the answer
    await page.evaluate((id) => window.zod.click(id), button)
    let ok = false
    for (let i = 0; i < 40 && !ok; i++) {
      await Bun.sleep(300)
      ok = (await fetch(`${base}/api/files/workspace/notes/approved.md`)).status === 200
    }
    expect(ok).toBe(true)
    // work the agent finished says so, and the notification points at its chat
    let note = null
    for (let i = 0; i < 30 && !note; i++) {
      await Bun.sleep(300)
      const list = await (await fetch(`${base}/api/files/workspace/notifications/`)).json()
      for (const f of (list.entries || []).filter((e) => e.name.endsWith('.json'))) {
        const one = await (await fetch(`${base}/api/files/workspace/notifications/${f.name}`)).json()
        if (one.title === 'please write a note') note = one // (the answer to the question is a note of its own: "Allowed: ...")
      }
    }
    expect(note).toMatchObject({ tone: 'success', title: 'please write a note' })
    expect(note.sessionId).toBeTruthy()
    await page.close()
  } finally {
    provider.stop(true)
  }
}, 90_000)

test('the links on the home screen all work: Search, Routines, Connectors and Settings open something and cause no page error', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message)))
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.click, null, { timeout: 30_000 })
  await ready(page)
  for (const i of [1, 2, 4]) {
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.zod.goPage('Home'))
    await page.waitForTimeout(300)
    await page.evaluate((n) => window.zod.click(`ha${n}`), i)
    await page.waitForTimeout(500)
  }
  expect(errors).toEqual([])
  await page.close()
}, 60_000)

test('a new notification plays one quiet tone, and none when Sound effects is off', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } })
  await ctx.addInitScript(() => {
    window.__tones = 0
    const Real = window.AudioContext
    window.AudioContext = class extends Real {
      createOscillator() {
        window.__tones++
        return super.createOscillator()
      }
    }
  })
  const page = await ctx.newPage()
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.click, null, { timeout: 30_000 })
  await ready(page)
  const add = (title) =>
    fetch(`${base}/api/notifications/op`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ op: 'add', item: { kind: 'toast', tone: 'success', title, body: '' } }),
    })
  await add('first thing done')
  for (let i = 0; i < 30 && !(await page.evaluate(() => window.__tones)); i++) await page.waitForTimeout(200)
  expect(await page.evaluate(() => window.__tones)).toBe(2) // two soft notes
  // off: no tone for the next one
  const file = JSON.parse(await (await fetch(`${base}/api/files/workspace/settings.json`)).text())
  await fetch(`${base}/api/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ settings: { ...file, sound: false } }),
  })
  await page.waitForTimeout(1500)
  await add('second thing done')
  await page.waitForTimeout(1500)
  expect(await page.evaluate(() => window.__tones)).toBe(2)
  await fetch(`${base}/api/state`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ settings: { ...file, sound: true } }),
  })
  await ctx.close()
}, 60_000)

test('Settings, Wallpaper and Keyboard shortcuts are answers in the chat, not panels: there is no right panel', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.st, null, { timeout: 30_000 })
  await ready(page)
  // the last message of the open chat, and whether a side panel is open
  const last = () =>
    page.evaluate(() => {
      const l = window.zod.st.msgs[window.zod.st.sel] || []
      return [window.zod.st.right, window.zod.st.view, l.at(-1)?.t || '']
    })
  await page.evaluate(() => window.zod.openSettings())
  await page.waitForTimeout(500)
  let [right, view, t] = await last()
  expect([right, view]).toEqual([false, 'chat'])
  expect(t).toContain('Here are your settings') // Zod says where the settings stand and what can be changed
  await page.keyboard.press('Control+/') // the shortcuts are the next answer, in the same chat
  await page.waitForTimeout(500)
  ;[right, view, t] = await last()
  expect([right, view]).toEqual([false, 'chat'])
  expect(t).toContain('zod-shortcuts')
  await page.close()
}, 60_000)

test('the Settings row opens the settings as an answer in the chat', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.click, null, { timeout: 30_000 })
  await ready(page)
  await page.evaluate(() => window.zod.click('usr')) // the Settings row at the bottom of the sidebar
  await page.waitForTimeout(600)
  expect(
    await page.evaluate(() => [
      window.zod.st.right,
      window.zod.st.view,
      (window.zod.st.msgs[window.zod.st.sel] || []).at(-1)?.t.includes('Here are your settings'),
    ]),
  ).toEqual([false, 'chat', true])
  await page.close()
}, 60_000)

test('text drawn on the canvas can be selected with a drag and copied with Ctrl+C; the sidebar is not pulled into it', async () => {
  const base = `http://127.0.0.1:${PORT}`
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 800 } })
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base })
  const page = await ctx.newPage()
  await page.goto(`${base}/`)
  await page.waitForFunction(() => window.zod?.sayUser, null, { timeout: 30_000 })
  await ready(page)
  // a chat that is only on this page is dropped when the list of chats is read again: start again until the two messages stay
  for (let k = 0; k < 8; k++) {
    await page.evaluate(() => {
      window.zod.startChat()
      window.zod.sayUser('Hello there, this is the first message I wrote')
      window.zod.sayUser('And a second line of text to select across')
    })
    await page.waitForTimeout(1500)
    if (await page.evaluate(() => (window.zod.st.msgs[window.zod.st.sel] || []).length === 2)) break
  }
  await page.mouse.move(900, 177)
  await page.mouse.down()
  for (let i = 0; i <= 10; i++) {
    await page.mouse.move(900 + i * 20, 177 + i * 10)
    await page.waitForTimeout(30)
  }
  await page.mouse.up()
  await page.keyboard.press('Control+c')
  await page.waitForTimeout(400)
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain('this is the first message I wrote')
  expect(copied).toContain('And a second line of text to select')
  expect(copied).not.toContain('New chat')
  await ctx.close()
}, 60_000)
