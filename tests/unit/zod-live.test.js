import { describe, expect, test } from 'bun:test'
import { applyEvent, createLive } from '../../src/client/three/zodLive.js'

const run = 'chat1'
const play = (events, model = 'Sonnet') => {
  const list = []
  const live = new Map()
  const out = events.map((e) => applyEvent(list, live, { runId: run, ...e }, model))
  return { list, live, out }
}

describe('zodLive applyEvent', () => {
  test('a streamed thought keeps its own spaces and line breaks, so it stays markdown and no word is split', () => {
    const { list } = play([
      { kind: 'msg_start', msg: { mid: 'm1' } },
      ...['**Plan**', '\n\n', '- anal', 'yze', ' the', ' ask', '\n', '- reply'].map((text) => ({
        kind: 'thinking',
        mid: 'm1',
        text,
      })),
    ])
    expect(list[0].thought).toBe('**Plan**\n\n- analyze the ask\n- reply')
  })

  test('a streamed reply grows one message and ends it', () => {
    const { list, live, out } = play([
      { kind: 'msg_start', msg: { mid: 'm1' } },
      { kind: 'token', mid: 'm1', text: 'Hel' },
      { kind: 'token', mid: 'm1', text: 'lo' },
      { kind: 'msg_end', mid: 'm1' },
      { kind: 'done' },
    ])
    expect(list).toHaveLength(1)
    expect(list[0].t).toBe('Hello')
    // the window types it out behind what arrived (smooth), so `shown` is not jumped to the end by the events
    expect(list[0]).toMatchObject({ smooth: true, streaming: false, shown: 0 })
    expect(list[0].thinking).toBe(false)
    expect(live.size).toBe(0)
    expect(out.map((x) => x.ended)).toEqual([false, false, false, false, true])
  })

  test('tool calls are recorded as steps and finished by id', () => {
    const { list } = play([
      { kind: 'msg_start', msg: { mid: 'm1' } },
      { kind: 'tool_start', mid: 'm1', run: { id: 't1', name: 'fs_read', status: 'running' } },
      { kind: 'tool_end', mid: 'm1', rid: 't1', patch: { status: 'success', durationMs: 12 } },
    ])
    expect(list[0].steps).toEqual(['fs read'])
    expect(list[0].tools[0]).toMatchObject({ id: 't1', status: 'success', durationMs: 12 })
  })

  test('a decision of the decision model is a finished row among the steps', () => {
    const { list } = play([
      { kind: 'msg_start', msg: { mid: 'm1' } },
      {
        kind: 'decision',
        mid: 'm1',
        run: {
          id: 'd1',
          name: 'decision',
          status: 'success',
          args: { tool: 'decision' },
          result: 'Chose to use zod_show · 92%',
        },
      },
    ])
    expect(list[0].tools[0]).toMatchObject({ id: 'd1', name: 'decision', status: 'success' })
  })

  test('an error with no reply open becomes a reply; with one open it marks it', () => {
    const a = play([{ kind: 'error', text: 'No provider' }])
    expect(a.list[0].error).toBe('No provider')
    expect(a.out[0].ended).toBe(true)
    const b = play([
      { kind: 'msg_start', msg: { mid: 'm' } },
      { kind: 'error', text: 'boom' },
    ])
    expect(b.list).toHaveLength(1)
    expect(b.list[0].error).toBe('boom')
  })

  test('a user_msg from elsewhere is added once, not twice', () => {
    const list = [{ r: 'u', t: 'hi' }]
    const live = new Map()
    applyEvent(list, live, { kind: 'user_msg', runId: run, msg: { text: 'hi' } })
    applyEvent(list, live, { kind: 'user_msg', runId: run, msg: { text: 'again' } })
    expect(list.map((m) => m.t)).toEqual(['hi', 'again'])
  })

  test('approval cards open and resolve', () => {
    const { list } = play([
      { kind: 'msg_start', msg: { mid: 'm' } },
      { kind: 'confirm', id: 'c1', text: 'Run it?' },
      { kind: 'confirm_resolved', id: 'c1', ok: true },
    ])
    expect(list[0].approval.state).toBe('allowed')
  })

  test('unknown events and tokens for no open reply change nothing', () => {
    const { list, out } = play([{ kind: 'token', mid: 'x', text: 'lost' }, { kind: 'whatever' }])
    expect(list).toHaveLength(0)
    expect(out.every((x) => !x.changed)).toBe(true)
  })
})

describe('zodLive createLive', () => {
  test('send posts the run to /api/chat and events reach listeners', async () => {
    const calls = []
    const fetchImpl = async (url, opts) => {
      calls.push([url, JSON.parse(opts.body)])
      return { json: async () => ({ ok: true }) }
    }
    class FakeWS {
      constructor(url) {
        FakeWS.last = this
        this.url = url
      }
    }
    const live = createLive({ base: 'http://127.0.0.1:1', fetchImpl, WebSocketImpl: FakeWS })
    const seen = []
    live.onEvent((e) => seen.push(e))
    live.connect()
    expect(FakeWS.last.url).toBe('ws://127.0.0.1:1/zod-chat')
    FakeWS.last.onopen()
    expect(live.connected()).toBe(true)
    FakeWS.last.onmessage({ data: JSON.stringify({ type: 'chat', runId: 'r', event: { kind: 'token', text: 'x' } }) })
    expect(seen).toEqual([{ kind: 'token', text: 'x', runId: 'r' }])
    expect(await live.send('r', 'hello')).toEqual({ ok: true })
    expect(calls[0]).toEqual(['http://127.0.0.1:1/api/chat', { runId: 'r', prompt: 'hello' }])
    live.close()
  })
})

describe('zodLive chatsFromState', () => {
  test('saved chats become sidebar rows and messages, newest first', async () => {
    const { chatsFromState } = await import('../../src/client/three/zodLive.js')
    const data = {
      runs: [
        { id: 'old', title: 'Old', createdAt: 1, messages: [{ role: 'user', text: 'a' }] },
        {
          id: 'new',
          title: 'New',
          createdAt: 5,
          messages: [
            { role: 'user', text: 'hi', files: [{ name: 'x.txt' }] },
            { role: 'system', text: 'skip me' },
            { role: 'assistant', text: 'hello', mid: 'm', toolRuns: [{ id: 't', name: 'fs_read', status: 'success' }] },
          ],
        },
        { id: 'c', title: 'A routine', type: 'cron', createdAt: 9, messages: [] },
      ],
      crons: [{ runSessions: [{ runId: 'old' }] }],
    }
    const { convs, msgs } = chatsFromState(data, 'M')
    expect(convs.map((c) => c.id)).toEqual(['c', 'new', 'old'])
    expect(convs.map((c) => c.kind)).toEqual(['schedule', 'chat', 'schedule'])
    expect(msgs.new.map((m) => m.r)).toEqual(['u', 'a'])
    expect(msgs.new[0].files).toEqual(['x.txt'])
    expect(msgs.new[1]).toMatchObject({ t: 'hello', shown: 5, steps: ['fs read'], model: 'M' })
    expect(chatsFromState(null)).toEqual({ convs: [], msgs: {} })
  })

  test('a chat is timed and placed by when it last changed (updatedAt), not by when it was made', async () => {
    const { chatsFromState } = await import('../../src/client/three/zodLive.js')
    const data = {
      runs: [
        { id: 'made-early', title: 'Old but used now', createdAt: 1, updatedAt: 90, messages: [] },
        { id: 'made-late', title: 'New but untouched', createdAt: 50, messages: [] },
        { id: 'never-updated', title: 'Only created', createdAt: 60, messages: [] },
      ],
    }
    const { convs } = chatsFromState(data, 'M')
    expect(convs.map((c) => c.id)).toEqual(['made-early', 'never-updated', 'made-late']) // newest activity first
    expect(convs[0].ts).toBe(90) // the sidebar's time is the last change, not createdAt 1
    expect(convs[1].ts).toBe(60) // no updatedAt: createdAt stands in
  })
})

describe('zodLive settings', () => {
  test('settingsBody carries every plain setting and keeps the server slices', async () => {
    const { settingsBody } = await import('../../src/client/three/zodLive.js')
    const data = {
      runs: [{ id: 'a' }],
      crons: [{ id: 'c' }],
      notifications: [1],
      settings: { llmModel: 'old', other: 1 },
      extra: { x: 1 },
    }
    const body = settingsBody(data, { llmModel: 'new', llmApiKey: 'k', notAllowed: 'no' })
    expect(body.settings).toEqual({ llmModel: 'new', other: 1, llmApiKey: 'k', notAllowed: 'no' })
    expect(body.extra).toEqual({ x: 1 })
    expect(body.runs).toBeUndefined()
    expect(body.crons).toBeUndefined()
    expect(body.$keepCrons && body.$keepNotifications).toBe(true)
    expect(settingsBody(null, {}).settings).toEqual({})
  })
})

describe('zodLive routines', () => {
  test('schedules become routines and invocations become runs', async () => {
    const { routinesFromList, runsFromHistory } = await import('../../src/client/three/zodLive.js')
    const rs = routinesFromList([
      { id: 'builtin-a', title: 'A', what: 'do a', enabled: false, hasScript: true, status: 'error' },
      { id: 'mine', title: 'B', mode: 'daily', time: '08:30' },
      null,
    ])
    expect(rs).toHaveLength(2)
    expect(rs[0]).toMatchObject({ id: 'builtin-a', on: false, builtin: true, goal: 'do a', status: 'error' })
    expect(rs[1]).toMatchObject({ on: true, builtin: false, mode: 'daily', time: '08:30' })
    const runs = runsFromHistory(rs[0], {
      invocations: [
        {
          id: 'i1',
          status: 'error',
          startedAt: '2026-12-01T10:00:00Z',
          finishedAt: '2026-12-01T10:00:02Z',
          error: 'boom',
        },
      ],
    })
    expect(runs[0]).toMatchObject({ id: 'i1', rid: 'builtin-a', status: 'failed', ms: 2000, result: 'boom' })
    expect(runsFromHistory(rs[0], null)).toEqual([])
  })
})

describe('the look the object holds and the canvas draws', () => {
  test('appearance and colorTheme map to the canvas theme and cTheme, both ways', async () => {
    const { displayFromServer, serverSettings } = await import('../../src/client/three/zodLive.js')
    expect(displayFromServer({ appearance: 'light', colorTheme: 'synthwave' })).toEqual({
      theme: 'light',
      cTheme: 'synthwave',
    })
    expect(displayFromServer({ colorTheme: 'default' })).toEqual({ cTheme: 'zod' })
    expect(serverSettings({ theme: 'dark', cTheme: 'zod', llmModel: 'm' })).toMatchObject({
      appearance: 'dark',
      colorTheme: 'default',
      llmModel: 'm',
    })
  })
})

describe('a thought survives the chat file', () => {
  test('written with the reply and read back, whole, even with lines that look like structure', async () => {
    const { toMarkdown, fromMarkdown } = await import('../../src/shared/chat-markdown.js')
    const thought = '**Plan**\n\n- one\n    - tool fake ok #1\n## not a heading\n\n```js\nconst a = 1\n```'
    const run = {
      id: 'c1',
      title: 't',
      messages: [
        { role: 'user', text: 'hi' },
        {
          role: 'assistant',
          text: 'hello',
          thought,
          toolRuns: [{ id: 'x', name: 'zod_status', status: 'ok', args: {}, result: 'fine' }],
        },
        { role: 'assistant', text: 'no thought here' },
      ],
    }
    const back = fromMarkdown(toMarkdown(run))
    expect(back.messages[1].thought).toBe(thought)
    expect(back.messages[1].text).toBe('hello')
    expect(back.messages[1].toolRuns).toHaveLength(1)
    expect(back.messages[2].thought).toBeUndefined()
    const text = toMarkdown(run)
    expect(text.split('\n').filter((l) => l.startsWith('    - thought ')).length).toBe(1) // one line, so the file stays readable and splittable
  })
})
