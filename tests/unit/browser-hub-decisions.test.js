import { describe, expect, test } from 'bun:test'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

describe('the decision model (the Decisions API)', () => {
  const COLOUR_ANSWER = {
    colour: { choice: 'blue', probabilities: { blue: 6, navy: 3, nonsense: 5 } },
    mode: { choice: 'light' },
    main: { choice: 'blue' },
    second: { choice: 'ghost' },
    accent: { choice: 'amber' },
  }
  function decisionHub({ answers, listed = ['jev/1'], settings = {} } = {}) {
    const calls = { decisions: [], chat: 0, lists: 0 }
    const hub = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      fetchImpl: async (url, init = {}) => {
        const u = String(url)
        if (u.includes('/models?output_modalities=decisions')) {
          calls.lists++
          return Response.json({
            data: listed.map((id) => ({ id, architecture: { output_modalities: ['decisions'] } })),
          })
        }
        if (u.endsWith('/models')) return Response.json({ data: [{ id: 'chat/a' }, { id: 'jev/1' }, { id: 'chat/b' }] })
        if (u.endsWith('/decisions')) {
          const body = JSON.parse(init.body)
          calls.decisions.push({ body, auth: init.headers?.authorization })
          return Response.json({ answers: typeof answers === 'function' ? answers(body) : answers })
        }
        calls.chat++
        return Response.json({ choices: [{ message: { content: '{}' } }] })
      },
    })
    const ready = hub.handle(
      'POST',
      '/api/state',
      '',
      JSON.stringify({
        settings: { llmBaseUrl: 'https://p.test/v1', llmModel: 'chat/a', llmApiKey: 'k-key-key-key-key', ...settings },
      }),
    )
    return { hub, calls, ready }
  }

  test('colours: asks the decision model typed questions on /decisions and draws its probabilities', async () => {
    const { hub, calls, ready } = decisionHub({ answers: COLOUR_ANSWER, settings: { decisionModel: 'jev/1' } })
    await ready
    const r = (await hub.handle('GET', '/api/colors', '?words=midnight%20ocean')).json
    expect(r.ok).toBe(true)
    expect(r.model).toBe('jev/1')
    expect(r.stripes.map((s) => s.name)).toEqual(['blue', 'navy']) // 'nonsense' is not a colour
    expect(r.stripes[0].p).toBeCloseTo(6 / 9)
    expect(r).toMatchObject({ mode: 'light', roles: { main: 'blue', second: '', accent: 'amber' } })
    const sent = calls.decisions[0]
    expect(Object.keys(sent.body.questions)).toEqual(['colour', 'mode', 'main', 'second', 'accent'])
    expect(sent.body.model).toBe('jev/1')
    expect(JSON.parse(sent.body.state)).toEqual({ phrase: 'midnight ocean' })
    expect(sent.auth).toBe('Bearer k-key-key-key-key')
    expect(calls.chat).toBe(0) // nothing went to a chat model
  })

  test('components: the decision model picks the kind and the data, and the catalog checks it', async () => {
    const { hub, calls, ready } = decisionHub({
      answers: { kind: { choice: 'data' }, source: { choice: 'usage.weekday' }, view: { choice: 'columns' } },
      settings: { decisionModel: 'jev/1' },
    })
    await ready
    const r = (await hub.handle('GET', '/api/ui', '?words=show%20my%20messages%20by%20day')).json
    expect(r).toMatchObject({
      ok: true,
      model: 'jev/1',
      spec: { kind: 'data', source: 'usage.weekday', view: 'columns' },
    })
    expect(calls.decisions.length).toBe(1)
    const bad = decisionHub({
      answers: { kind: { choice: 'data' }, source: { choice: 'not.a.source' } },
      settings: { decisionModel: 'jev/1' },
    })
    await bad.ready
    expect((await bad.hub.handle('GET', '/api/ui', '?words=x')).json.ok).toBe(false)
  })

  test('its own address and key win; the linked key is not sent to another address; a chat model is asked in words instead', async () => {
    // an address of its own needs a key of its own: the linked model's key is never sent there
    const bare = decisionHub({
      answers: COLOUR_ANSWER,
      settings: { decisionModel: 'jev/1', decisionBaseUrl: 'https://d.test/v1' },
    })
    await bare.ready
    expect((await bare.hub.handle('GET', '/api/colors', '?words=x')).json.error).toContain('no model is ready')
    expect(bare.calls.decisions.length).toBe(0)
    const own = decisionHub({
      answers: COLOUR_ANSWER,
      settings: { decisionModel: 'jev/1', decisionBaseUrl: 'https://d.test/v1', decisionApiKey: 'd-key-d-key-d-key' },
    })
    await own.ready
    expect((await own.hub.handle('GET', '/api/colors', '?words=x')).json.ok).toBe(true)
    expect(own.calls.decisions[0].auth).toBe('Bearer d-key-d-key-d-key')

    const chat = decisionHub({ answers: COLOUR_ANSWER, listed: [], settings: {} }) // no decision model listed: the linked chat model answers in words
    await chat.ready
    await chat.hub.handle('GET', '/api/colors', '?words=x')
    expect(chat.calls.decisions.length).toBe(0)
    expect(chat.calls.chat).toBe(1)

    const forced = decisionHub({ answers: COLOUR_ANSWER, listed: [], settings: { decisionApi: 'decisions' } }) // the person says it is on the Decisions API
    await forced.ready
    expect((await forced.hub.handle('GET', '/api/colors', '?words=x')).json.ok).toBe(true)
    expect(forced.calls.decisions.length).toBe(1)
  })

  test('the model picker for the decision model lists the ones that answer with decisions first', async () => {
    const { hub, ready } = decisionHub({ answers: {}, listed: ['jev/1'], settings: { decisionModel: 'jev/1' } })
    await ready
    expect((await hub.handle('GET', '/api/models', '?for=decision')).json).toEqual({
      ok: true,
      models: ['jev/1', 'chat/a', 'chat/b'],
      decisions: 1,
    })
    expect((await hub.handle('GET', '/api/models', '')).json.models).toEqual(['chat/a', 'jev/1', 'chat/b'])
  })
})

describe('the decision harness: parallel looks and evidence', () => {
  test('two looking tools run in one cycle, and the report carries what the steps returned', async () => {
    const { createDecider } = await import('../../src/client/runtime/browser-hub/decide.js')
    const tool = (n) => ({
      type: 'function',
      function: { name: n, description: n, parameters: { type: 'object', properties: {} } },
    })
    const d = createDecider({
      baseUrl: 'https://d.test/v1',
      model: 'd1',
      fetchImpl: async () =>
        Response.json({
          answers: {
            next: {
              type: 'choice',
              choice: 'zod_status',
              probabilities: { zod_status: 0.6, routine_list: 0.35, browser_tabs: 0.05 },
            },
            done: { type: 'noul', noul: 0 },
            more_to_do: { type: 'noul', noul: 1 },
            needs_person: { type: 'noul', noul: 0 },
            can_continue: { type: 'noul', noul: 1 },
            stuck: { type: 'noul', noul: 0 },
          },
        }),
    })
    const tools = [tool('zod_status'), tool('routine_list'), tool('browser_tabs')]
    const r = await d.decide(
      { objective: 'how is everything?', history: [], last: null, did: false },
      tools,
      undefined,
      (n) => n !== 'browser_tabs',
    )
    expect(r).toMatchObject({ op: 'call', name: 'zod_status', also: ['routine_list'] })
    const alone = await d.decide(
      { objective: 'x', history: [], last: null, did: false },
      tools,
      undefined,
      (n) => n === 'zod_status',
    )
    expect(alone.also).toEqual([])
  })
})

describe('the chat model list', () => {
  test('is read from the provider without a key, so it can be searched and picked before one is saved', async () => {
    const seen = []
    const hub = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      fetchImpl: async (url, init = {}) => {
        seen.push({ url: String(url), auth: init.headers?.authorization })
        return Response.json({ data: [{ id: 'openrouter/free' }, { id: 'a/b' }] })
      },
    })
    await hub.handle('POST', '/api/state', '', JSON.stringify({ settings: { llmBaseUrl: 'https://p.test/v1' } }))
    const r = await hub.handle('GET', '/api/models')
    expect(r.json).toEqual({ ok: true, models: ['openrouter/free', 'a/b'] })
    expect(seen.at(-1).auth).toBeUndefined()
  })
})

describe('the default chat model', () => {
  test('a saved key with no model name chosen uses openrouter/free, as Settings shows; another address needs a name', async () => {
    const { providerOf } = await import('../../src/client/runtime/browser-hub/provider.js')
    expect(providerOf({}, 'k-key-key-key-key')).toMatchObject({ ready: true, model: 'openrouter/free' })
    expect(providerOf({}, '').ready).toBe(false)
    expect(providerOf({ llmBaseUrl: 'https://p.test/v1' }, 'k')).toMatchObject({ ready: false, model: '' })
    expect(providerOf({ llmBaseUrl: 'http://127.0.0.1:11434/v1', llmModel: 'qwen' }, '').ready).toBe(true)
  })
})

describe('a busy decision model', () => {
  const COLOUR = {
    colour: { choice: 'blue', probabilities: { blue: 6, navy: 3 } },
    mode: { choice: 'light' },
    main: { choice: 'blue' },
    second: { choice: 'navy' },
    accent: { choice: 'amber' },
  }
  function make({
    decisionStatus,
    chatJson = '{"colour":{"blue":5,"navy":2},"mode":"dark","main":"blue","second":"navy","accent":"amber"}',
  }) {
    let decisions = 0
    let chat = 0
    const hub = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      retryMs: 1,
      fetchImpl: async (url) => {
        const u = String(url)
        if (u.includes('output_modalities=decisions'))
          return Response.json({ data: [{ id: 'jev/1', architecture: { output_modalities: ['decisions'] } }] })
        if (u.endsWith('/decisions')) {
          decisions++
          const st = decisionStatus(decisions)
          return st === 200 ? Response.json({ answers: COLOUR }) : new Response('slow down', { status: st })
        }
        chat++
        return Response.json({ choices: [{ message: { content: chatJson } }] })
      },
    })
    const ready = hub.handle(
      'POST',
      '/api/state',
      '',
      JSON.stringify({
        settings: {
          llmBaseUrl: 'https://p.test/v1',
          llmModel: 'chat/a',
          llmApiKey: 'k-key-key-key-key',
          decisionModel: 'jev/1',
        },
      }),
    )
    return { hub, ready, counts: () => ({ decisions, chat }) }
  }
  test('429 once is retried and works; 429 always falls back to the chat model; both failing says it is busy', async () => {
    const a = make({ decisionStatus: (n) => (n === 1 ? 429 : 200) })
    await a.ready
    expect((await a.hub.handle('GET', '/api/colors', '?words=ocean')).json.ok).toBe(true)
    expect(a.counts()).toEqual({ decisions: 2, chat: 0 })
    const b = make({ decisionStatus: () => 429 })
    await b.ready
    const rb = (await b.hub.handle('GET', '/api/colors', '?words=ocean')).json
    expect(rb.ok).toBe(true)
    expect(b.counts().chat).toBe(1)
    const c = make({ decisionStatus: () => 429, chatJson: 'not json' })
    await c.ready
    const rc = (await c.hub.handle('GET', '/api/colors', '?words=ocean')).json
    expect(rc.ok).toBe(false)
    expect(rc.error).toContain('busy')
  })
})

describe('a busy chat provider', () => {
  test('a 429 is asked again and the answer comes through', async () => {
    let calls = 0
    const sse = (text) =>
      new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`, {
        status: 200,
      })
    const hub = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      retryMs: 1,
      fetchImpl: async () =>
        ++calls === 1 ? new Response('{"error":{"message":"rate limited"}}', { status: 429 }) : sse('hello back'),
    })
    const events = []
    hub.sockets.add({ deliver: (d) => events.push(JSON.parse(d)) })
    await hub.handle(
      'POST',
      '/api/state',
      '',
      JSON.stringify({ settings: { llmBaseUrl: 'https://p.test/v1', llmModel: 'm', llmApiKey: 'k-key-key-key-key' } }),
    )
    await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: 'busy1', prompt: 'hi' }))
    for (let i = 0; i < 200 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
    expect(
      events
        .filter((e) => e.event.kind === 'token')
        .map((e) => e.event.text)
        .join(''),
    ).toBe('hello back')
    expect(calls).toBe(2)
  })
})
