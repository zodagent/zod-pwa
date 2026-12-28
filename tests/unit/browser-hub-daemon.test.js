import { describe, expect, test } from 'bun:test'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { ZOD_TOOLS } from '../../src/client/runtime/browser-hub/zod-tools.js'
import { fromMarkdown } from '../../src/shared/chat-markdown.js'

const PROVIDER = 'https://p.test/v1'
const sse = (parts) =>
  new Response(
    new ReadableStream({
      start(c) {
        const enc = new TextEncoder()
        for (const p of parts) c.enqueue(enc.encode(`data: ${typeof p === 'string' ? p : JSON.stringify(p)}\n\n`))
        c.close()
      },
    }),
    { status: 200 },
  )
const say = (t) => ({ choices: [{ delta: { content: t } }] })
const callTool = (id, name, args) => ({
  choices: [{ delta: { tool_calls: [{ index: 0, id, function: { name, arguments: JSON.stringify(args) } }] } }],
})

/** An in-process daemon on port 8785 (and a model provider): fetch is routed to them by address. */
function world({ turns = [], paired = true, decide = null, savedPort = 8785 } = {}) {
  const daemon = {
    calls: [],
    saved: [],
    removed: [],
    enabled: {},
    token: 'tok-tok-tok-tok-tok-tok-tok-tok',
    code: 'ABCD1234',
    tasks: {},
  }
  const provider = { bodies: [], decisions: [] }
  const tools = [
    { name: 'browser_tabs', description: 'tabs', inputSchema: { type: 'object', properties: {} } },
    {
      name: 'shell_run',
      description: 'run',
      inputSchema: { type: 'object', properties: { command: { type: 'string' } } },
    },
    {
      name: 'browser_open',
      description: 'open',
      inputSchema: { type: 'object', properties: { url: { type: 'string' } } },
    },
    { name: 'shell_list', description: 'list', inputSchema: { type: 'object', properties: {} } },
    {
      name: 'shell_stop',
      description: 'stop',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
    },
  ]
  const text = (t) => Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: t }] } })
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    const body = init.body ? JSON.parse(init.body) : {}
    if (u.origin === 'https://p.test') {
      if (u.pathname.endsWith('/decisions') && decide) {
        provider.decisions.push(body)
        return Response.json({ answers: decide(body, provider.decisions.length) })
      }
      if (u.pathname.endsWith('/chat/completions')) {
        provider.bodies.push(body)
        const turn = turns.shift()
        if (!turn) return sse([say('done'), '[DONE]'])
        return turn instanceof Response ? turn : sse([...turn, '[DONE]'])
      }
      return Response.json({ choices: [{ message: { content: '{}' } }] })
    }
    if (u.origin !== 'http://127.0.0.1:8785') throw new TypeError('Failed to fetch')
    if (u.pathname === '/api/browser/hello')
      return Response.json({ ok: true, app: 'zod-bridge', daemon: true, version: '0.6.0' })
    if (u.pathname === '/api/pair') {
      return body.code === daemon.code
        ? Response.json({ ok: true, token: daemon.token })
        : Response.json({ ok: false, error: 'wrong or expired code' }, { status: 403 })
    }
    if (init.headers?.authorization !== `Bearer ${daemon.token}`) return Response.json({ ok: false }, { status: 401 })
    if (u.pathname === '/api/daemon/status')
      return Response.json({
        ok: true,
        version: '0.6.0',
        port: 8785,
        paused: false,
        extension: { connected: true, version: '1.17.0' },
      })
    if (u.pathname === '/api/daemon/connectors')
      return Response.json({
        ok: true,
        servers: daemon.connected
          ? [{ id: 'memory', name: 'Memory', status: 'connected', tools: [{ name: 'create' }] }]
          : [],
        catalog: [
          {
            id: 'memory',
            name: 'Memory',
            cat: 'Productivity',
            desc: 'x',
            transport: 'stdio',
            added: !!daemon.connected,
          },
        ],
      })
    if (u.pathname === '/api/daemon/connectors/connect') {
      daemon.connected = body.id
      return Response.json({ ok: true })
    }
    if (u.pathname === '/api/daemon/pause') return Response.json({ ok: true, paused: true })
    if (u.pathname === '/api/daemon/tasks/save') {
      daemon.saved.push(body)
      daemon.tasks[body.name] = body
      return Response.json({ ok: true })
    }
    if (u.pathname === '/api/daemon/tasks/set') {
      daemon.enabled[body.name] = body.enabled
      return Response.json({ ok: true })
    }
    if (u.pathname === '/api/daemon/tasks/remove')
      return void daemon.removed.push(body.name) || Response.json({ ok: true })
    if (u.pathname === '/api/daemon/tasks/run') return Response.json({ ok: true, status: 'ok', output: '3\n', ms: 12 })
    if (u.pathname === '/api/daemon/tasks/log')
      return Response.json({
        ok: true,
        last: '# 2026-12-23T09:00:00Z schedule ok 5ms\n\nhello from schedule\n',
        runs: [{ trigger: 'schedule', status: 'ok', started: '2026-12-23T09:00:00Z', ms: 5 }],
      })
    if (u.pathname === '/mcp') {
      if (body.method === 'tools/list') return Response.json({ jsonrpc: '2.0', id: 1, result: { tools } })
      daemon.calls.push([body.params.name, body.params.arguments])
      if (body.params.name === 'shell_list')
        return text(JSON.stringify({ commands: [{ id: 'abc', command: 'sleep 9', pid: 42, running: true }] }))
      if (body.params.name === 'browser_tabs' && daemon.noChrome)
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: 'Chrome is not connected.' }], isError: true },
        })
      if (body.params.name === 'shell_run')
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: 'no such file' }], isError: true },
        })
      return text(body.params.name === 'browser_tabs' ? '[{"id":1,"title":"Zod"}]' : 'ok')
    }
    return new Response('', { status: 404 })
  }
  const secrets = paired ? { daemon: JSON.stringify({ port: savedPort, token: daemon.token }) } : {}
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    secrets,
    fetchImpl,
    version: '1',
    build: 'b',
  })
  const events = []
  hub.sockets.add({ deliver: (d) => events.push(JSON.parse(d)) })
  return { hub, daemon, provider, events, secrets }
}
const post = (hub, path, body) => hub.handle('POST', path, '', JSON.stringify(body))
const link = (hub) =>
  post(hub, '/api/state', { settings: { llmBaseUrl: PROVIDER, llmModel: 'm1', llmApiKey: 'k-key-key-key-key' } })
const done = async (hub) => {
  for (let i = 0; i < 200 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
}
const kinds = (events) => events.map((e) => e.event.kind)
const waitFor = async (fn) => {
  for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 10))
}

describe('the link to the daemon', () => {
  test('finds it, pairs with a one-time code, and reports status; a wrong code is refused', async () => {
    const { hub, secrets } = world({ paired: false })
    expect((await hub.handle('GET', '/api/daemon')).json).toMatchObject({
      running: true,
      paired: false,
      installed: true,
    })
    const bad = await post(hub, '/api/daemon/pair', { code: 'WRONG' })
    expect(bad.status).toBe(400)
    expect(bad.json.ok).toBe(false)
    expect(secrets.daemon).toBeUndefined()
    expect((await post(hub, '/api/daemon/pair', { code: 'ABCD1234' })).json).toEqual({ ok: true, port: 8785 })
    expect(JSON.parse(secrets.daemon).port).toBe(8785)
    expect((await hub.handle('GET', '/api/daemon')).json).toMatchObject({
      running: true,
      paired: true,
      version: '0.6.0',
      extension: { connected: true },
    })
    expect((await post(hub, '/api/daemon/pause', {})).json.paused).toBe(true)
    expect((await post(hub, '/api/daemon/start', {})).status).toBe(409)
    await post(hub, '/api/daemon/unlink', {})
    expect((await hub.handle('GET', '/api/daemon')).json.paired).toBe(false)
  })

  test('finds the daemon again when it is no longer on the port this browser remembers', async () => {
    // the browser remembers 8786 (an older copy of the daemon); the daemon answers on 8785
    const { hub, secrets } = world({ savedPort: 8786 })
    expect(JSON.parse(secrets.daemon).port).toBe(8786)
    expect((await post(hub, '/api/daemon/pause', {})).json.paused).toBe(true)
    expect(JSON.parse(secrets.daemon).port).toBe(8785) // kept for next time
    expect(hub.link.paired()).toBe(true)
    // and with no daemon anywhere it still says so, and still remembers the pairing
    const kept = { daemon: JSON.stringify({ port: 8786, token: 'tok-tok-tok-tok-tok-tok-tok-tok' }) }
    const lost = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      secrets: kept,
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch')
      },
    })
    expect((await post(lost, '/api/daemon/pause', {})).status).toBe(409)
    expect(JSON.parse(kept.daemon).port).toBe(8786)
  })

  test('says so when no daemon runs, and forgets a daemon that stopped accepting it', async () => {
    const none = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch')
      },
    })
    expect((await none.handle('GET', '/api/daemon')).json).toMatchObject({ running: false, paired: false })
    const { hub, daemon } = world()
    daemon.token = 'a-different-token-a-different-tok'
    expect((await post(hub, '/api/daemon/pause', {})).status).toBe(409)
    expect(hub.link.paired()).toBe(false)
  })

  test("the terminal screen lists and stops the daemon's background commands", async () => {
    const { hub, daemon } = world()
    expect((await hub.handle('GET', '/api/terminal')).json).toEqual({
      ok: true,
      enabled: true,
      processes: [{ id: 'abc', command: 'sleep 9', pid: 42, running: true }],
    })
    await post(hub, '/api/terminal/stop', { id: 'abc' })
    expect(daemon.calls.at(-1)).toEqual(['shell_stop', { id: 'abc' }])
    expect((await world({ paired: false }).hub.handle('GET', '/api/terminal')).json.enabled).toBe(false)
  })
})

describe("the chat uses the daemon's tools", () => {
  test('a browser tool without Chrome connected tells the model where to install the extension', async () => {
    const { hub, provider, daemon } = world({
      turns: [[callTool('c1', 'browser_tabs', {})], [say('Install the extension.')]],
    })
    daemon.noChrome = true
    await link(hub)
    await post(hub, '/api/chat', { runId: 'e1', prompt: 'what tabs are open?' })
    await done(hub)
    const toolMsg = provider.bodies[1].messages.find((m) => m.role === 'tool')
    expect(toolMsg.content).toContain('zodagent.com/resources/download')
  })

  test('a looking tool runs at once, shows as a step, and its result goes back to the model', async () => {
    const { hub, daemon, provider, events } = world({
      turns: [[callTool('c1', 'browser_tabs', {})], [say('You have one tab: Zod.')]],
    })
    await link(hub)
    await post(hub, '/api/chat', { runId: 'r1', prompt: 'what tabs are open?' })
    await done(hub)
    expect(provider.bodies[0].tools.map((t) => t.function.name)).toEqual(
      expect.arrayContaining(['browser_tabs', 'shell_run', 'routine_save']),
    )
    expect(daemon.calls).toEqual([['browser_tabs', {}]])
    const k = kinds(events)
    expect(k).not.toContain('confirm')
    expect(k.indexOf('msg_start')).toBeLessThan(k.indexOf('tool_start'))
    expect(k.indexOf('tool_end')).toBeLessThan(k.indexOf('token'))
    expect(
      events.find((e) => e.event.kind === 'tool_end' && !String(e.event.rid).startsWith('d')).event.patch,
    ).toMatchObject({
      status: 'success',
      result: '[{"id":1,"title":"Zod"}]',
    })
    const second = provider.bodies[1].messages
    expect(second.at(-2)).toMatchObject({
      role: 'assistant',
      tool_calls: [{ id: 'c1', function: { name: 'browser_tabs' } }],
    })
    expect(second.at(-1)).toEqual({ role: 'tool', tool_call_id: 'c1', content: '[{"id":1,"title":"Zod"}]' })
    const chat = fromMarkdown((await hub.handle('GET', '/api/files/chats/r1.md')).text)
    expect(chat.messages.at(-1).text).toBe('You have one tab: Zod.')
    expect(chat.messages.at(-1).toolRuns.find((t) => t.name !== 'decision')).toMatchObject({
      name: 'browser_tabs',
      status: 'success',
    })
  })

  test('a changing tool asks first: Allow runs it, Deny does not, and the model is told', async () => {
    for (const allow of [true, false]) {
      const { hub, daemon, events, provider } = world({
        turns: [[callTool('c2', 'shell_run', { command: 'ls /nope' })], [say('ok')]],
      })
      await link(hub)
      await post(hub, '/api/chat', { runId: 'r2', prompt: 'list it' })
      await waitFor(() => events.some((e) => e.event.kind === 'confirm'))
      const ask = events.find((e) => e.event.kind === 'confirm').event
      expect(ask.text).toContain('shell run: ls /nope')
      expect(daemon.calls.length).toBe(0) // nothing ran while it waited
      expect((await post(hub, '/api/confirm', { id: ask.id, ok: allow })).json.ok).toBe(true)
      await done(hub)
      expect(daemon.calls.length).toBe(allow ? 1 : 0)
      expect(kinds(events)).toContain('confirm_resolved')
      const back = provider.bodies[1].messages.at(-1).content
      expect(back).toBe(allow ? 'Error: no such file' : 'Error: the person did not allow it')
      expect(
        events.find((e) => e.event.kind === 'tool_end' && !String(e.event.rid).startsWith('d')).event.patch.status,
      ).toBe('error')
    }
  })

  test('Auto asks nothing, Plan offers no tools, a block in Settings stops a call', async () => {
    const auto = world({ turns: [[callTool('c3', 'shell_run', { command: 'echo hi' })], [say('x')]] })
    await post(auto.hub, '/api/state', {
      settings: { llmBaseUrl: PROVIDER, llmModel: 'm1', llmApiKey: 'k-key-key-key-key', yolo: true },
    })
    await post(auto.hub, '/api/chat', { runId: 'r3', prompt: 'go' })
    await done(auto.hub)
    expect(kinds(auto.events)).not.toContain('confirm')
    expect(auto.daemon.calls.length).toBe(1)

    const plan = world({ turns: [[say('First I would...')]] })
    await post(plan.hub, '/api/state', {
      settings: { llmBaseUrl: PROVIDER, llmModel: 'm1', llmApiKey: 'k-key-key-key-key', planMode: true },
    })
    await post(plan.hub, '/api/chat', { runId: 'r4', prompt: 'plan it' })
    await done(plan.hub)
    expect(plan.provider.bodies[0].tools).toBeUndefined()
    expect(plan.provider.bodies[0].messages[0].content).toContain('Plan mode')

    const block = world({ turns: [[callTool('c5', 'shell_run', { command: 'x' })], [say('x')]] })
    await post(block.hub, '/api/state', {
      settings: { llmBaseUrl: PROVIDER, llmModel: 'm1', llmApiKey: 'k-key-key-key-key', permAsk: 'deny' },
    })
    await post(block.hub, '/api/chat', { runId: 'r5', prompt: 'go' })
    await done(block.hub)
    expect(block.daemon.calls.length).toBe(0)
    expect(
      block.events.find((e) => e.event.kind === 'tool_end' && !String(e.event.rid).startsWith('d')).event.patch.result,
    ).toContain('blocked')
  })

  test('without a paired daemon only Zods own tools (memory) are offered, no daemon ones; a model that refuses tools answers without them; Stop ends a waiting approval', async () => {
    const free = world({ turns: [[say('hi')]], paired: false })
    await link(free.hub)
    await post(free.hub, '/api/chat', { runId: 'r6', prompt: 'hi' })
    await done(free.hub)
    const offered = free.provider.bodies[0].tools.map((t) => t.function.name)
    expect(offered).toEqual([...ZOD_TOOLS.map((t) => t.function.name), 'skill_use', 'agent_run'])

    const picky = world({
      turns: [
        new Response(JSON.stringify({ error: { message: 'tools unsupported' } }), { status: 400 }),
        [say('plain answer')],
      ],
    })
    await link(picky.hub)
    await post(picky.hub, '/api/chat', { runId: 'r7', prompt: 'hi' })
    await done(picky.hub)
    expect(picky.provider.bodies.map((b) => !!b.tools)).toEqual([true, false])
    expect(
      picky.events
        .filter((e) => e.event.kind === 'token')
        .map((e) => e.event.text)
        .join(''),
    ).toBe('plain answer')

    const stop = world({ turns: [[callTool('c8', 'shell_run', { command: 'rm x' })]] })
    await link(stop.hub)
    await post(stop.hub, '/api/chat', { runId: 'r8', prompt: 'go' })
    await waitFor(() => stop.events.some((e) => e.event.kind === 'confirm'))
    await post(stop.hub, '/api/stop', { runId: 'r8' })
    await done(stop.hub)
    expect(stop.daemon.calls.length).toBe(0)
  })
})

describe('routines', () => {
  const source =
    '// weekdays 09:00 — count the tabs\nasync (input) => { const tabs = await zod.browser.tabs(); return tabs.length }'

  test("the chat can save one: a file the Routines screen reads, and a task on the daemon with the app's own schedule", async () => {
    const { hub, daemon } = world({
      turns: [
        [
          callTool('s1', 'routine_save', {
            id: 'count-tabs',
            when: 'weekdays 09:00',
            what: 'count the tabs',
            script: 'async (input) => { const tabs = await zod.browser.tabs(); return tabs.length }',
          }),
        ],
        [say('saved')],
      ],
    })
    await post(hub, '/api/state', {
      settings: { llmBaseUrl: PROVIDER, llmModel: 'm1', llmApiKey: 'k-key-key-key-key', yolo: true },
    })
    await post(hub, '/api/chat', { runId: 'r9', prompt: 'every weekday count my tabs' })
    await done(hub)
    const file = (await hub.handle('GET', '/api/files/workspace/routines/count-tabs.js')).text
    expect(file.split('\n')[0]).toBe('// weekdays 09:00 — count the tabs')
    const t = daemon.saved[0]
    expect(t).toMatchObject({ name: 'count-tabs', what: 'count the tabs', enabled: true, replace: true })
    expect(t.schedule).toMatchObject({ mode: 'weekly', days: [1, 2, 3, 4, 5], time: '09:00' })
    expect(t.script).toContain("import { tool, log } from 'zod-daemon'")
    expect(t.script).toContain('zod.browser.tabs()')
  })

  test('save checks the header and the code; run, switch off and remove go to the daemon; runs it did on its own come back', async () => {
    const { hub, daemon } = world()
    expect((await post(hub, '/api/schedules/op', { op: 'save', ref: 'Bad Id', source })).json.ok).toBe(false)
    expect(
      (await post(hub, '/api/schedules/op', { op: 'save', ref: 'x', source: 'no header\nasync () => 1' })).json.error,
    ).toContain('first line')
    expect(
      (await post(hub, '/api/schedules/op', { op: 'save', ref: 'x', source: '// daily 08:00 — x\nasync ( => {' })).json
        .error,
    ).toContain('does not compile')
    expect((await post(hub, '/api/schedules/op', { op: 'save', ref: 'count-tabs', source })).json).toMatchObject({
      ok: true,
      synced: true,
    })

    const ran = (await post(hub, '/api/schedules/op', { op: 'run', ref: 'count-tabs' })).json
    expect(ran).toEqual({ ok: true, result: '3' })
    const runs = JSON.parse((await hub.handle('GET', '/api/files/state/routines/count-tabs.json')).text).runs
    expect(runs[0]).toMatchObject({ status: 'ok', result: '3' })

    await post(hub, '/api/schedules/op', { op: 'toggle', ref: 'count-tabs' })
    expect(daemon.enabled['count-tabs']).toBe(false)
    expect((await hub.handle('GET', '/api/files/workspace/routines/')).json.entries.map((e) => e.name)).toContain(
      'count-tabs.off',
    )

    await hub.routines.pullRuns()
    const after = JSON.parse((await hub.handle('GET', '/api/files/state/routines/count-tabs.json')).text).runs
    expect(after.some((r) => r.startedAt === '2026-12-23T09:00:00Z' && r.result.includes('hello from schedule'))).toBe(
      true,
    )

    await post(hub, '/api/schedules/op', { op: 'remove', ref: 'count-tabs' })
    expect(daemon.removed).toEqual(['count-tabs'])
    expect((await hub.handle('GET', '/api/files/workspace/routines/count-tabs.js')).status).toBe(404)
  })

  test('without the daemon a routine is kept, and running it says what is needed', async () => {
    const { hub } = world({ paired: false })
    const r = (await post(hub, '/api/schedules/op', { op: 'save', ref: 'kept', source })).json
    expect(r).toMatchObject({ ok: true, saved: true })
    expect(r.warning).toContain('Zod daemon')
    expect((await post(hub, '/api/schedules/op', { op: 'run', ref: 'kept' })).json.error).toContain('Zod daemon')
  })
})

describe('colours and components from any model', () => {
  const hubWith = async (answer) => {
    const h = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      fetchImpl: async () => Response.json({ choices: [{ message: { content: answer } }] }),
    })
    await link(h)
    return h
  }

  test('colours: only known names, shares that add up, a mode and roles', async () => {
    const h = await hubWith(
      '```json\n{"colour":{"blue":3,"navy":1,"notacolour":9},"mode":"dark","main":"blue","second":"nonsense","accent":"amber"}\n```',
    )
    const r = (await h.handle('GET', '/api/colors', '?words=midnight%20ocean')).json
    expect(r.ok).toBe(true)
    expect(r.stripes.map((s) => s.name)).toEqual(['blue', 'navy'])
    expect(r.stripes[0].p).toBeCloseTo(0.75)
    expect(r).toMatchObject({ mode: 'dark', roles: { main: 'blue', second: '', accent: 'amber' } })
    expect((await h.handle('GET', '/api/colors', '')).json.error).toBe('say a few words')
    expect((await (await hubWith('no json at all')).handle('GET', '/api/colors', '?words=x')).json.error).toContain(
      'no colours',
    )
  })

  test('components: a form or data view from the catalog, and nothing the catalog does not allow', async () => {
    const form = await hubWith(
      '{"kind":"form","title":"About you","fields":[{"label":"Your name","type":"text"},{"label":"Colour","type":"choice","options":["red","blue"]},{"label":"Bad","type":"hologram"}]}',
    )
    const r = (await form.handle('GET', '/api/ui', '?words=ask%20my%20name')).json
    expect(r.ok).toBe(true)
    expect(r.spec.kind).toBe('form')
    expect(r.spec.fields.map((f) => f.type)).toEqual(['text', 'choice'])
    const bad = await hubWith('{"kind":"data","source":"made.up"}')
    expect((await bad.handle('GET', '/api/ui', '?words=x')).json.ok).toBe(false)
    const bare = createBrowserHub({
      files: createFileStore(memoryAdapter()),
      fetchImpl: async () => new Response('', { status: 500 }),
    })
    expect((await bare.handle('GET', '/api/ui', '?words=x')).json.error).toContain('no model is ready')
  })
})

describe('the decision harness runs the chat', () => {
  const no = { type: 'noul', noul: 0 }
  const yes = { type: 'noul', noul: 1 }
  // cycle 1 picks browser_tabs; cycle 2 says the work is done and the answer is written by the chat model
  const decide = (_body, n) =>
    n === 1
      ? {
          next: { type: 'choice', choice: 'browser_tabs', probabilities: { browser_tabs: 0.9 } },
          done: no,
          more_to_do: yes,
          needs_person: no,
          can_continue: yes,
          stuck: no,
        }
      : {
          next: { type: 'choice', choice: 'finish' },
          done: yes,
          more_to_do: no,
          needs_person: no,
          can_continue: yes,
          stuck: no,
          unverified_done: no,
        }

  test('the decision model picks the step, the chat model only writes the words', async () => {
    const { hub, daemon, provider, events } = world({ turns: [[say('You have one tab: Zod.')]], decide })
    await post(hub, '/api/state', {
      settings: {
        llmBaseUrl: PROVIDER,
        llmModel: 'm1',
        llmApiKey: 'k-key-key-key-key',
        decisionModel: 'jev/1',
        decisionBaseUrl: PROVIDER,
        decisionApiKey: 'd-key-d-key-d-key',
      },
    })
    await post(hub, '/api/chat', { runId: 'd1', prompt: 'what tabs are open?' })
    await done(hub)
    expect(provider.decisions).toHaveLength(2)
    expect(Object.keys(provider.decisions[0].questions.next.criteria)).toEqual(
      expect.arrayContaining(['browser_tabs', 'answer', 'finish', 'ask']),
    )
    expect(daemon.calls).toEqual([['browser_tabs', {}]])
    expect(provider.bodies).toHaveLength(1) // one chat call: the words
    expect(provider.bodies[0].tools).toBeUndefined()
    expect(
      events
        .filter((e) => e.event.kind === 'token')
        .map((e) => e.event.text)
        .join(''),
    ).toContain('one tab')
    expect(kinds(events)).toContain('tool_start')
  })

  test('without a usable decision the run goes on as a plain tool-calling conversation', async () => {
    const { hub, provider } = world({ turns: [[say('plain answer')]], decide: () => ({}) })
    await post(hub, '/api/state', {
      settings: {
        llmBaseUrl: PROVIDER,
        llmModel: 'm1',
        llmApiKey: 'k-key-key-key-key',
        decisionModel: 'jev/1',
        decisionBaseUrl: PROVIDER,
        decisionApiKey: 'd-key-d-key-d-key',
      },
    })
    await post(hub, '/api/chat', { runId: 'd2', prompt: 'hello' })
    await done(hub)
    expect(provider.bodies[0].tools.length).toBeGreaterThan(0)
  })
})
