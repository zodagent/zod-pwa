import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PROGRAM_FIRST_PROMPT } from '../../../src/server/agent/prompt-rules.js'
import { createRunAuthority } from '../../../src/server/agent/run-authority.js'
import { docWithRuns, saveDoc } from '../../helpers/chat-docs.js'

// The harness against a provider that streams like a real one: arguments in fragments, several tool calls in one
// turn, an unknown tool, a stream cut off by a stop, a stream that ends without its last message.
const dir = mkdtempSync(join(tmpdir(), 'zod-harness-runs-'))
const was = { ZOD_AGENT_DB: process.env.ZOD_AGENT_DB, ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')

const H = await (await import('../../helpers/agent-under-test.js')).loadAgent()
await import('../../../src/server/core/settings.js')
H.__useProvider() // no scripted provider here: the address below is the model
saveDoc(JSON.stringify({ runs: [] }))

const chunk = (delta, finish = null) =>
  'data: ' +
  JSON.stringify({
    id: 'x',
    object: 'chat.completion.chunk',
    created: 1,
    model: 'm1',
    choices: [{ index: 0, delta, finish_reason: finish }],
  }) +
  '\n\n'
const DONE = 'data: [DONE]\n\n'
const sse = (body) => new Response(body, { headers: { 'content-type': 'text/event-stream' } })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

afterAll(async () => {
  await H.closeAgent()
  rmSync(dir, { recursive: true, force: true })
})

// what the model was told came back from the last tool: the transcript's tool messages, or (the native engine's decision model reads a state) its "last"
const toolResults = (body) => {
  const tools = body.messages.filter((m) => m.role === 'tool')
  if (tools.length || false) return tools
  const state = JSON.parse(body.messages.at(-1).content)
  return state.last ? [{ content: state.last.text }] : []
}

const expectGoverning = (body) => {
  // the native engine's decision model reads a compact state with its own short instructions; the governing prompt goes to the specialist
  if (/^You operate Zod/.test(String(body.messages[0]?.content))) return
  expect(body.messages.filter((m) => m.role === 'system')).toHaveLength(1)
  const prompt = body.messages[0].content
  // the writer of plain words works from a short system prompt; the whole of how Zod works goes only to the one that writes a program
  expect(prompt.split(PROGRAM_FIRST_PROMPT).length).toBeLessThanOrEqual(2)
}

// one server per test, with its own script per request number
async function provider(turns) {
  let n = 0
  const seen = []
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      if (new URL(req.url).pathname.endsWith('/models')) return Response.json({ data: [] }) // the engine asks which models answer on the Decisions API
      const body = await req.json()
      expectGoverning(body)
      seen.push(body)
      const t = turns[Math.min(n++, turns.length - 1)]
      return sse(await t(body, n))
    },
  })
  return {
    server,
    seen,
    settings: { llmBaseUrl: `http://127.0.0.1:${server.port}/v1`, llmModel: 'm1', llmApiKey: 'k' },
  }
}
const tokens = (events) =>
  events
    .filter((e) => e.kind === 'token')
    .map((e) => e.text)
    .join('')

test('a tool call whose arguments arrive in fragments still runs with all of them', async () => {
  const { server, seen, settings } = await provider([
    // first turn: files_list, its arguments split over three deltas, then the answer
    () =>
      chunk({
        role: 'assistant',
        tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'files_list', arguments: '{"pa' } }],
      }) +
      chunk({ role: 'assistant', tool_calls: [{ index: 0, function: { arguments: 'th":' } }] }) +
      chunk({ role: 'assistant', tool_calls: [{ index: 0, function: { arguments: '"workspace"}' } }] }) +
      chunk({}, 'tool_calls') +
      DONE,
    () => chunk({ role: 'assistant', content: 'Two chats.' }) + chunk({}, 'stop') + DONE,
  ])
  try {
    const events = []
    await H.runAgent({
      req: {
        runId: 'frag-1',
        prompt: 'list two chats',
        settings,
        authority: createRunAuthority({ source: 'ui', attended: true }),
      },
      emit: (e) => events.push(e),
      ctrl: {},
      hostCall: async () => false,
    })
    const start = events.find((e) => e.kind === 'tool_start')
    expect(start).toBeTruthy()
    expect(start.run.args).toMatchObject({ tool: 'files_list', path: 'workspace' })
    expect(tokens(events)).toContain('Two chats.')
    // the tool call goes back to the model with its arguments intact (the folder it named was listed)
    const back = toolResults(seen[1])
    expect(String(back[0].content).startsWith('[')).toBe(true)
  } finally {
    server.stop(true)
  }
})

test('several tool calls in one turn all run, and the answer still lands', async () => {
  const { server, settings } = await provider([
    () =>
      chunk({
        role: 'assistant',
        tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'files_list', arguments: '{}' } }],
      }) +
      chunk({
        role: 'assistant',
        tool_calls: [
          { index: 1, id: 'b', type: 'function', function: { name: 'files_list', arguments: '{"path":"workspace"}' } },
        ],
      }) +
      chunk({}, 'tool_calls') +
      DONE,
    () => chunk({ role: 'assistant', content: 'Both done.' }) + chunk({}, 'stop') + DONE,
  ])
  try {
    const events = []
    await H.runAgent({
      req: {
        runId: 'par-1',
        prompt: 'do two things',
        settings,
        authority: createRunAuthority({ source: 'ui', attended: true }),
      },
      emit: (e) => events.push(e),
      ctrl: {},
      hostCall: async () => false,
    })
    expect(events.filter((e) => e.kind === 'tool_start').map((e) => e.run.args.tool)).toEqual([
      'files_list',
      'files_list',
    ])
    expect(events.filter((e) => e.kind === 'tool_end').every((e) => e.patch.status === 'success')).toBe(true)
    expect(tokens(events)).toContain('Both done.')
  } finally {
    server.stop(true)
  }
})

test('a tool that does not exist is an error the agent can read, not the end of the run', async () => {
  const { server, settings } = await provider([
    () =>
      chunk({
        role: 'assistant',
        tool_calls: [{ index: 0, id: 'x', type: 'function', function: { name: 'no_such_tool', arguments: '{}' } }],
      }) +
      chunk({}, 'tool_calls') +
      DONE,
    (body) => {
      const result = toolResults(body).at(-1)
      expect(String(result?.content)).toMatch(/no_such_tool|unknown|not found/i)
      return chunk({ role: 'assistant', content: 'I do not have that tool.' }) + chunk({}, 'stop') + DONE
    },
  ])
  try {
    const events = []
    await H.runAgent({
      req: {
        runId: 'unknown-1',
        prompt: 'use a tool you do not have',
        settings,
        authority: createRunAuthority({ source: 'ui', attended: true }),
      },
      emit: (e) => events.push(e),
      ctrl: {},
      hostCall: async () => false,
    })
    expect(tokens(events)).toContain('I do not have that tool.')
  } finally {
    server.stop(true)
  }
})

test('a stream that ends without finish_reason still gives its whole answer', async () => {
  const { server, settings } = await provider([
    () =>
      chunk({ role: 'assistant', content: 'The list ' }) + chunk({ role: 'assistant', content: 'is empty.' }) + [DONE],
  ])
  try {
    const events = []
    await H.runAgent({
      req: {
        runId: 'nofinish-1',
        prompt: 'anything',
        settings,
        authority: createRunAuthority({ source: 'ui', attended: true }),
      },
      emit: (e) => events.push(e),
      ctrl: {},
      hostCall: async () => false,
    })
    expect(tokens(events)).toContain('The list is empty.')
  } finally {
    server.stop(true)
  }
})

test('a stop ends the run where it is, and the same chat answers again afterwards', async () => {
  let first = true
  const { server, settings } = await provider([
    async () => {
      await sleep(400) // long enough for the stop to arrive while this is open
      return (
        chunk({ role: 'assistant', content: 'Part one. ' }) +
        chunk({ role: 'assistant', content: 'Part two.' }) +
        chunk({}, 'stop') +
        DONE
      )
    },
    () => chunk({ role: 'assistant', content: 'Answered after the stop.' }) + chunk({}, 'stop') + DONE,
  ])
  try {
    const ctrl = {}
    const events = []
    const running = H.runAgent({
      req: {
        runId: 'stop-1',
        prompt: 'start',
        settings,
        authority: createRunAuthority({ source: 'ui', attended: true }),
      },
      emit: (e) => events.push(e),
      ctrl,
      hostCall: async () => false,
    })
    await sleep(150)
    ctrl.stopped = true
    ctrl.abort?.()
    await Promise.race([running.catch(() => {}), sleep(6000)])
    expect(first).toBe(true)
    first = false
    // the run ended and left nothing streaming
    const runs = docWithRuns().runs || []
    const chat = runs.find((r) => r.id === 'stop-1')
    const stuck = chat ? (chat.messages || []).filter((m) => m.streaming) : []
    expect(stuck).toEqual([])

    const after = []
    await H.runAgent({
      req: {
        runId: 'stop-1',
        prompt: 'and now?',
        settings,
        authority: createRunAuthority({ source: 'ui', attended: true }),
      },
      emit: (e) => after.push(e),
      ctrl: {},
      hostCall: async () => false,
    })
    expect(tokens(after)).toContain('Answered after the stop.')
  } finally {
    server.stop(true)
  }
})

const toolThenSilence = () =>
  chunk({
    role: 'assistant',
    tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'files_list', arguments: '{}' } }],
  }) +
  chunk({}, 'tool_calls') +
  DONE
const emptyAnswer = () => chunk({ role: 'assistant' }) + chunk({}, 'stop') + DONE

test('a turn that stops after a tool with no message is asked once for its report, and the report is shown', async () => {
  const { server, seen, settings } = await provider([
    toolThenSilence,
    emptyAnswer, // the model goes quiet after the tool result
    () =>
      chunk({ role: 'assistant', content: 'I listed the workspace: two chats, nothing left to do.' }) +
      chunk({}, 'stop') +
      DONE,
  ])
  try {
    const events = []
    await H.runAgent({
      req: {
        runId: 'rep-1',
        prompt: 'look at the workspace',
        settings,
        authority: createRunAuthority({ source: 'ui', attended: true }),
      },
      emit: (e) => events.push(e),
      ctrl: {},
      hostCall: async () => false,
    })
    expect(seen).toHaveLength(3) // the tool call, the silence, the one ask
    expect(JSON.stringify(seen[2].messages.at(-1))).toContain('ended without a final message')
    expect(tokens(events)).toContain('I listed the workspace: two chats, nothing left to do.')
  } finally {
    server.stop(true)
  }
})

test('the report is asked for once: a model that stays silent does not loop, and a normal answer is not asked again', async () => {
  const quiet = await provider([toolThenSilence, emptyAnswer, emptyAnswer, emptyAnswer])
  try {
    const events = []
    await H.runAgent({
      req: {
        runId: 'rep-2',
        prompt: 'look again',
        settings: quiet.settings,
        authority: createRunAuthority({ source: 'ui', attended: true }),
      },
      emit: (e) => events.push(e),
      ctrl: {},
      hostCall: async () => false,
    })
    // one ask, never a second (the native engine's decision model is asked once more, to see the account failed and end the turn)
    expect(
      quiet.seen.filter((b) => JSON.stringify(b.messages.at(-1)).includes('ended without a final message')),
    ).toHaveLength(1)
    expect(quiet.seen.length).toBeLessThanOrEqual(4)
    expect(tokens(events).length).toBeGreaterThan(0) // the bubble is not left empty
  } finally {
    quiet.server.stop(true)
  }
  const fine = await provider([
    toolThenSilence,
    () => chunk({ role: 'assistant', content: 'All good.' }) + chunk({}, 'stop') + DONE,
  ])
  try {
    const events = []
    await H.runAgent({
      req: {
        runId: 'rep-3',
        prompt: 'look once',
        settings: fine.settings,
        authority: createRunAuthority({ source: 'ui', attended: true }),
      },
      emit: (e) => events.push(e),
      ctrl: {},
      hostCall: async () => false,
    })
    expect(fine.seen).toHaveLength(2) // it spoke: nothing more was asked
    expect(tokens(events)).toContain('All good.')
  } finally {
    fine.server.stop(true)
  }
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
