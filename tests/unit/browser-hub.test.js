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
    expect((await hub.handle('GET', '/api/backup/git')).json.ok).toBe(false)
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
    expect((await hub.handle('GET', '/api/unified')).json.model).toEqual({ ready: true, name: 'm1', hasKey: true })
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
