import { describe, expect, test } from 'bun:test'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { fromMarkdown } from '../../src/shared/chat-markdown.js'

// a provider that streams like an OpenAI-compatible one
const sse = (parts) =>
  new Response(
    new ReadableStream({
      start(c) {
        const enc = new TextEncoder()
        for (const p of parts) c.enqueue(enc.encode(`data: ${typeof p === 'string' ? p : JSON.stringify(p)}\n\n`))
        c.close()
      },
    }),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  )
const delta = (t) => ({ choices: [{ delta: { content: t } }] })

function setup(fetchImpl) {
  const secrets = {}
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    secrets,
    fetchImpl,
    version: '9.9.9',
    origin: 'https://x.test',
  })
  const events = []
  hub.sockets.add({ deliver: (d) => events.push(JSON.parse(d)) })
  return { hub, secrets, events }
}
const post = (hub, path, body) => hub.handle('POST', path, '', JSON.stringify(body))
const settle = async (hub) => {
  for (let i = 0; i < 100 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
}

describe('the file store', () => {
  test('files, folders, listing and removal', async () => {
    const f = createFileStore(memoryAdapter())
    await f.write('chats/a.md', 'one')
    await f.write('chats/b.md', 'two')
    await f.write('workspace/settings.json', '{}')
    expect((await f.list('chats')).map((e) => e.name)).toEqual(['a.md', 'b.md'])
    expect((await f.list('')).map((e) => [e.name, e.dir])).toEqual([
      ['chats', true],
      ['workspace', true],
    ])
    expect(await f.read('chats/a.md')).toBe('one')
    expect(await f.read('chats/none.md')).toBeNull()
    await f.remove('chats')
    expect(await f.list('chats')).toEqual([])
    expect(await f.read('workspace/settings.json')).toBe('{}')
  })
})

describe('the hub answers the page', () => {
  test('boot answers and the files API', async () => {
    const { hub } = setup(async () => new Response('', { status: 500 }))
    expect((await hub.handle('GET', '/api/bootstrap')).json).toMatchObject({
      ok: true,
      version: '9.9.9',
      unified: '/api/unified',
    })
    expect((await hub.handle('GET', '/api/unified')).json.model.ready).toBe(false)
    expect((await hub.handle('GET', '/api/running')).json).toEqual({ ok: true, runIds: [] })
    expect((await hub.handle('GET', '/api/files/chats/')).json).toEqual({ ok: true, entries: [] })
    expect((await hub.handle('GET', '/api/files/workspace/settings.json')).status).toBe(404)
    await hub.handle('PUT', '/api/files/chats/x.md', '', '# hi')
    expect((await hub.handle('GET', '/api/files/chats/x.md')).text).toBe('# hi')
    expect((await hub.handle('GET', '/api/files/chats/')).json.entries.map((e) => e.name)).toEqual(['x.md'])
    expect((await hub.handle('GET', '/api/nope')).status).toBe(404)
  })

  test('settings go to the settings file and the key stays out of it', async () => {
    const { hub, secrets } = setup(async () => new Response('', { status: 500 }))
    await post(hub, '/api/state', {
      settings: { llmBaseUrl: 'https://p.test/v1', llmModel: 'm1', llmApiKey: 'sk-secret-secret-secret' },
    })
    const file = (await hub.handle('GET', '/api/files/workspace/settings.json')).text
    expect(file).toContain('"llmModel": "m1"')
    expect(file).not.toContain('sk-secret')
    expect(secrets.llmApiKey).toBe('sk-secret-secret-secret')
    expect((await hub.handle('GET', '/api/unified')).json.model).toEqual({
      ready: true,
      name: 'm1',
      hasKey: true,
      base: 'https://p.test/v1',
    })
  })

  test("the model list comes from the person's own provider", async () => {
    const seen = []
    const { hub } = setup(async (url, init) => {
      seen.push([String(url), init?.headers?.authorization])
      return Response.json({ data: [{ id: 'a/b' }, { id: 'c/d' }] })
    })
    await post(hub, '/api/state', { settings: { llmBaseUrl: 'https://p.test/v1', llmApiKey: 'k-key-key-key-key' } })
    expect((await hub.handle('GET', '/api/models')).json).toEqual({ ok: true, models: ['a/b', 'c/d'] })
    expect(seen[0]).toEqual(['https://p.test/v1/models', 'Bearer k-key-key-key-key'])
  })
})

describe('a chat run in the browser', () => {
  test("streams the answer as the server's events and saves the chat as a markdown file", async () => {
    const calls = []
    const { hub, events } = setup(async (url, init) => {
      calls.push([String(url), JSON.parse(init.body)])
      return sse([delta('Hel'), delta('lo '), delta('there'), '[DONE]'])
    })
    await post(hub, '/api/state', {
      settings: { llmBaseUrl: 'https://p.test/v1', llmModel: 'm1', llmApiKey: 'k-key-key-key-key' },
    })
    expect((await post(hub, '/api/chat', { runId: 'chat1', prompt: 'Say hello please' })).json.ok).toBe(true)
    await settle(hub)

    const kinds = events.map((e) => e.event.kind)
    expect(kinds[0]).toBe('run_state')
    expect(kinds).toContain('user_msg')
    expect(
      kinds
        .filter((k) => k === 'token')
        .map((_, i) => events.filter((e) => e.event.kind === 'token')[i].event.text)
        .join(''),
    ).toBe('Hello there')
    expect(kinds.indexOf('msg_start')).toBeLessThan(kinds.indexOf('token'))
    expect(kinds.indexOf('msg_end')).toBeGreaterThan(kinds.lastIndexOf('token'))
    expect(kinds.at(-1)).toBe('run_state')
    expect(kinds).toContain('done')
    expect(events.every((e) => e.type === 'chat' && e.runId === 'chat1')).toBe(true)

    expect(calls[0][0]).toBe('https://p.test/v1/chat/completions')
    expect(calls[0][1].model).toBe('m1')
    expect(calls[0][1].stream).toBe(true)
    expect(calls[0][1].messages.at(-1)).toEqual({ role: 'user', content: 'Say hello please' })

    const run = fromMarkdown((await hub.handle('GET', '/api/files/chats/chat1.md')).text)
    expect(run.title).toBe('Say hello please')
    expect(run.messages.map((m) => [m.role, m.text])).toEqual([
      ['user', 'Say hello please'],
      ['assistant', 'Hello there'],
    ])

    // the second message sends the whole conversation
    await post(hub, '/api/chat', { runId: 'chat1', prompt: 'And again?' })
    await settle(hub)
    expect(calls[1][1].messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user'])
  })

  test('tells the model what the page shows in the chat, without saving it in the chat', async () => {
    const calls = []
    const { hub } = setup(async (_url, init) => {
      calls.push(JSON.parse(init.body))
      return sse([delta('ok'), '[DONE]'])
    })
    await post(hub, '/api/state', {
      settings: { llmBaseUrl: 'https://p.test/v1', llmModel: 'm1', llmApiKey: 'k-key-key-key-key' },
    })
    const ui =
      'Person: Check for updates\nZod showed: [card: Updates: the version running. You can: zod_status]\nNow: update: Up to date (v9.9.9).'
    await post(hub, '/api/chat', { runId: 'u1', prompt: 'What changed in the last version?', ui })
    await settle(hub)
    expect(calls[0].messages[0].role).toBe('system')
    expect(calls[0].messages[0].content).toContain("On the person's screen in this chat")
    expect(calls[0].messages[0].content).toContain('Check for updates')
    expect(calls[0].messages.slice(1).map((m) => m.content)).toEqual(['What changed in the last version?'])
    const saved = (await hub.handle('GET', '/api/files/chats/u1.md')).text
    expect(saved).not.toContain('Check for updates')
    // nothing on screen: the system text is unchanged
    await post(hub, '/api/chat', { runId: 'u2', prompt: 'hi' })
    await settle(hub)
    expect(calls[1].messages[0].content).not.toContain('On the person')
  })

  test('says plainly when no model is linked or the provider fails', async () => {
    const { hub, events } = setup(
      async () => new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 }),
    )
    await post(hub, '/api/chat', { runId: 'c0', prompt: 'hi' })
    await settle(hub)
    const said = (evs) =>
      evs
        .filter((e) => e.event.kind === 'token')
        .map((e) => e.event.text)
        .join('')
    expect(said(events)).toContain('No model is linked')

    events.length = 0
    await post(hub, '/api/state', {
      settings: { llmBaseUrl: 'https://p.test/v1', llmModel: 'm1', llmApiKey: 'k-key-key-key-key' },
    })
    await post(hub, '/api/chat', { runId: 'c1', prompt: 'hi' })
    await settle(hub)
    expect(said(events)).toContain('The model did not answer: the provider refused the key')
    expect(events.at(-2).event.kind).toBe('done')
  })

  test('stop ends a run that is waiting on the provider', async () => {
    const { hub, events } = setup(
      (_url, init) =>
        new Promise((_res, rej) =>
          init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' }))),
        ),
    )
    await post(hub, '/api/state', {
      settings: { llmBaseUrl: 'https://p.test/v1', llmModel: 'm1', llmApiKey: 'k-key-key-key-key' },
    })
    await post(hub, '/api/chat', { runId: 'c2', prompt: 'slow' })
    await new Promise((r) => setTimeout(r, 30))
    expect((await hub.handle('GET', '/api/running')).json.runIds).toEqual(['c2'])
    expect((await post(hub, '/api/stop', { runId: 'c2' })).json.stopped).toBe(true)
    await settle(hub)
    expect(events.at(-1).event).toEqual({ kind: 'run_state', runId: 'c2', active: false })
  })
})

describe('update now', () => {
  const versions = (v) => async () => Response.json(v)
  test('says up to date for the same build, available for a newer one, and applies on request', async () => {
    let applied = 0
    const mk = (live) =>
      createBrowserHub({
        files: createFileStore(memoryAdapter()),
        fetchImpl: versions(live),
        version: '4.0.0',
        build: 'b1',
        applyUpdate: async () => void applied++,
      })
    const same = mk({ version: '4.0.0', build: 'b1' })
    expect((await same.handle('POST', '/api/updater/check')).json).toMatchObject({
      ok: true,
      state: 'idle',
      current: '4.0.0',
    })
    expect((await same.handle('GET', '/api/updater/status')).json.info).toBeNull()

    const newer = mk({ version: '4.0.1', build: 'b2' })
    expect((await newer.handle('GET', '/api/updater/status')).json.state).toBe('idle')
    await newer.handle('POST', '/api/updater/check')
    const s = (await newer.handle('GET', '/api/updater/status')).json
    expect(s.state).toBe('available')
    expect(s.info.version).toBe('4.0.1')
    expect(newer.updater.available()).toBe(true)
    expect((await newer.handle('POST', '/api/updater/apply')).json).toEqual({ ok: true })
    expect(applied).toBe(1)
  })

  test('an unreachable site is said plainly and is not an update', async () => {
    const h = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      fetchImpl: async () => new Response('', { status: 503 }),
      build: 'b1',
    })
    const s = (await h.handle('POST', '/api/updater/check')).json
    expect(s.state).toBe('idle')
    expect(s.error).toBe('Could not reach the update server.')
  })
})

describe('the wallpaper library, as the previous version kept it', () => {
  const tree = {
    sha: 'abc123',
    tree: [
      ...Array.from({ length: 150 }, (_, i) => ({ type: 'blob', path: `main/pic-${i}.png` })),
      { type: 'blob', path: 'main/readme.md' },
      { type: 'blob', path: 'other/skip.png' },
      { type: 'tree', path: 'main/dir' },
    ],
  }
  const shipped = ['https://raw.example/shipped-1.png', 'https://raw.example/shipped-2.png']
  const fetcher =
    (calls, { treeOk = true } = {}) =>
    async (url) => {
      calls.push(String(url))
      if (String(url).includes('library.json')) return Response.json({ items: shipped })
      if (String(url).includes('git/trees')) return treeOk ? Response.json(tree) : new Response('', { status: 403 })
      if (String(url).includes('wallwidgy')) return Response.json({ wallpapers: ['https://raw.example/sample.png'] })
      return new Response('', { status: 404 })
    }
  const lib = async (calls, opts) => {
    const hub = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      fetchImpl: fetcher(calls, opts),
      libraryUrl: 'wallpapers/library.json',
    })
    const get = async (q) => (await hub.handle('GET', '/api/wallpaper/library', q)).json
    return { hub, get }
  }
  const settle = () => new Promise((r) => setTimeout(r, 30))

  test("answers at once from the shipped list, then keeps the repository's own list", async () => {
    const calls = []
    const { get } = await lib(calls)
    const first = await get('?offset=0&limit=5')
    expect(first.total).toBe(2) // the shipped copy answered at once
    expect(first.items[0]).toEqual({ url: shipped[0], thumb: expect.stringContaining('wsrv.nl/?url=') })
    await settle()
    const next = await get('?offset=0&limit=200')
    expect(next.total).toBe(150) // only main/*.png|jpg|webp: no readme, nothing outside main/, no folders
    expect(next.items[0].url).toMatch(
      /^https:\/\/raw\.githubusercontent\.com\/not-ayan\/storage\/main\/main\/pic-\d+\.png$/,
    )
    expect(calls.filter((c) => c.includes('git/trees')).length).toBe(1) // kept: not asked again
  })

  test('the order is fixed (the same every time) and a page is a page', async () => {
    const a = await lib([])
    await a.get('?limit=1')
    await settle()
    const b = await lib([])
    await b.get('?limit=1')
    await settle()
    const one = (await a.get('?offset=10&limit=3')).items.map((i) => i.url)
    expect(one).toEqual((await b.get('?offset=10&limit=3')).items.map((i) => i.url))
    expect(one.length).toBe(3)
    expect((await a.get('?offset=149&limit=24')).items.length).toBe(1)
  })

  test('when GitHub says no the shipped list keeps working', async () => {
    const calls = []
    const { get } = await lib(calls, { treeOk: false })
    expect((await get('?limit=24')).total).toBe(2)
    await settle()
    expect((await get('?limit=24')).total).toBe(2)
  })

  test('the splash asks for pictures kept in full (none here), a count, and one picture by place', async () => {
    const { get } = await lib([], { treeOk: false })
    expect(await get('?offset=-1&limit=1')).toMatchObject({ ok: true, items: [] })
    expect((await get('?limit=1')).total).toBe(2)
    expect((await get('?offset=1&limit=1')).items[0].url).toBe(shipped[1])
  })

  test('a chosen picture comes back resized through the public proxy, and an added picture stays in this browser', async () => {
    const { hub } = await lib([])
    const c = (await post(hub, '/api/wallpaper/cache', { url: 'https://raw.example/a b.png' })).json
    expect(c.ok).toBe(true)
    expect(c.url).toStartWith('https://wsrv.nl/?url=https%3A%2F%2Fraw.example%2Fa%20b.png&w=2560')
    expect((await post(hub, '/api/wallpaper/cache', { url: 'not an address' })).json.ok).toBe(false)

    const dataUrl = `data:image/png;base64,${btoa('PNGDATA')}`
    const saved = (await post(hub, '/api/wallpaper/save', { dataUrl, name: 'mine.png' })).json
    expect(saved.ok).toBe(true)
    expect(saved.url).toStartWith('/api/wallpaper/upload/')
    expect((await hub.handle('GET', saved.url)).dataUrl).toBe(dataUrl)
    expect((await post(hub, '/api/wallpaper/save', { dataUrl: 'data:text/html;base64,AAAA' })).json.ok).toBe(false)
    expect((await hub.handle('GET', '/api/wallpaper/upload/..%2Fsettings')).status).toBe(404)
    expect((await post(hub, '/api/wallpaper/desktop', { url: 'x' })).json.ok).toBe(false)
  })
})

describe('the window in another language', () => {
  const linkedHub = async (answer) => {
    const calls = []
    const hub = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      fetchImpl: async (_url, init) => {
        calls.push(JSON.parse(init.body))
        return Response.json({ choices: [{ message: { content: answer } }] })
      },
    })
    await hub.handle(
      'POST',
      '/api/state',
      '',
      JSON.stringify({ settings: { llmBaseUrl: 'https://p.test/v1', llmModel: 'm1', llmApiKey: 'k-key-key-key-key' } }),
    )
    return { hub, calls }
  }
  const ask = (hub, body) => hub.handle('POST', '/api/i18n', '', JSON.stringify(body)).then((r) => r.json)

  test('translates the labels once, keeps them, and asks again only for new ones', async () => {
    const { hub, calls } = await linkedHub(
      'Here you go: ```{"Settings":"Ajustes","Chats":"Chats <script>","Too long":"x"}```',
    )
    expect((await hub.handle('GET', '/api/i18n', '?lang=es')).json).toEqual({ ok: true, lang: 'es', dict: {} })
    const r = await ask(hub, { lang: 'es', name: 'Spanish', strings: ['Settings', 'Chats', 'Bad\nlabel'] })
    expect(r.dict.Settings).toBe('Ajustes')
    expect(r.dict).not.toHaveProperty('Bad\nlabel')
    expect(calls[0].messages[1].content).toContain('into Spanish')
    expect((await hub.handle('GET', '/api/i18n', '?lang=es')).json.dict.Settings).toBe('Ajustes')
    await ask(hub, { lang: 'es', name: 'Spanish', strings: ['Settings'] }) // already kept: no new request
    expect(calls.length).toBe(1)
  })

  test('refuses a bad language and says plainly when no model is linked', async () => {
    const { hub } = await linkedHub('{}')
    expect((await hub.handle('GET', '/api/i18n', '?lang=../x')).json).toEqual({ ok: false, reason: 'unknown language' })
    expect(await ask(hub, { lang: 'es', strings: ['A'] })).toEqual({ ok: false, reason: 'unknown language' })
    const bare = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      fetchImpl: async () => new Response('', { status: 500 }),
    })
    expect((await ask(bare, { lang: 'es', name: 'Spanish', strings: ['A'] })).reason).toContain('no model is linked')
  })
})
