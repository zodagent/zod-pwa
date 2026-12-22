import { afterAll, afterEach, beforeAll, beforeEach, expect, spyOn, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineTool, Type } from '../../../src/engine/define.js'

const dir = mkdtempSync(join(tmpdir(), 'zod-authority-'))
const was = { ZOD_AGENT_DB: process.env.ZOD_AGENT_DB, ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')

const settings = { llmBaseUrl: 'http://faux.local/v1', llmModel: 'faux-1', llmApiKey: '' }
const world = { reads: 0, writes: [], started: null }
let db, R, I, B, K, G, M, S, C, P, H, fx, faux

beforeAll(async () => {
  db = await import('../../../src/server/core/settings.js')
  db.saveSettings(settings)
  R = await import('../../../src/server/agent/run-authority.js')
  I = await import('../../../src/server/hub/chat-ingress.js')
  B = await import('../../../src/server/capability/bridge.js')
  K = await import('../../../src/shared/capability/kernel.js')
  G = await import('../../../src/server/agent/tool-authority.js')
  M = await import('../../../src/server/capability/meta-tools.js')
  S = await import('../../../src/server/capability/script-tool.js')
  C = await import('../../../src/shared/tool-authority.js')
  P = await import('../../../src/server/agent/tool-policy.js')
  fx = await import('../../helpers/faux.js')
  H = await (await import('../../helpers/agent-under-test.js')).loadAgent()
  const add = (cap) => B.registry.add(K.defineCapability(cap), { replace: true })
  add({ id: 'auth.read', summary: 'Read a test value.', input: {}, risk: 'read', run: () => ({ n: ++world.reads }) })
  add({
    id: 'auth.write',
    summary: 'Write a test value.',
    input: { v: 'string' },
    risk: 'write',
    confirm: (a) => `Write ${a.v}`,
    run: (a) => {
      world.writes.push(a.v)
      return { written: a.v }
    },
  })
  add({
    id: 'auth.always',
    summary: 'Always ask before a test change.',
    input: {},
    risk: 'write',
    confirm: () => 'Always ask',
    alwaysAsk: true,
    run: () => ({ done: true }),
  })
  add({
    id: 'auth.quiet',
    summary: 'A quiet test change.',
    input: {},
    risk: 'write',
    confirm: () => '',
    run: () => ({ done: true }),
  })
  add({
    id: 'auth.legacy',
    tool: 'auth_legacy',
    summary: 'A quiet legacy test change.',
    input: {},
    risk: 'write',
    legacy: true,
    confirm: () => '',
    run: () => ({ done: true }),
  })
  add({
    id: 'auth.cancel',
    summary: 'Wait for cancellation.',
    input: {},
    risk: 'read',
    run: (_a, ctx) =>
      new Promise((_resolve, reject) => {
        world.started()
        if (ctx.signal?.aborted) reject(new Error('stopped'))
        else ctx.signal?.addEventListener('abort', () => reject(new Error('stopped')), { once: true })
      }),
  })
  faux = fx.fauxProvider({ provider: 'custom', models: [{ id: 'faux-1' }] })
  H.__useProvider(() => faux.provider)
  H.setAgentHub({ broadcastChat: () => {} })
})

beforeEach(() => {
  world.reads = 0
  world.writes.length = 0
  world.started = null
  P.setPolicy({ auth_read: '', auth_write: '', auth_always: '', auth_quiet: '', auth_legacy: '' })
})

afterEach(() => {
  P.setPolicy({ auth_read: '', auth_write: '', auth_always: '', auth_quiet: '', auth_legacy: '' })
})

afterAll(async () => {
  await H.closeAgent()
  for (const cap of B.registry.list({ prefix: 'auth.' })) B.registry.remove(cap.id)
  rmSync(dir, { recursive: true, force: true })
})

function memoApi(conversationId, callId = '') {
  const memo = new Map()
  const api = {
    conversationId,
    memo: async (...args) => {
      if (args.length === 2) return memo.get(args[0])
      memo.set(args[0], args[1])
    },
  }
  if (callId) api.callId = callId
  return api
}

const executionApi = (hook, callId) => ({ conversationId: hook.conversationId, callId, memo: hook.memo })

function gateFor(id, run = {}, unattendedOk = true) {
  const conversationId = `conv-${id}`,
    callId = `call-${id}`,
    api = memoApi(conversationId),
    asks = [],
    notices = []
  const live = new Map([
    [
      conversationId,
      {
        runId: `run-${id}`,
        source: 'ui',
        attended: true,
        unattended: false,
        yolo: false,
        planMode: false,
        readOnly: false,
        agentTools: null,
        ask: async (text) => {
          asks.push(text)
          return true
        },
        ...run,
      },
    ],
  ])
  const gate = G.createToolGate({
    live,
    pluginCall: async (name) => (name === 'unattendedOk' ? unattendedOk : ''),
    tellChat: (...args) => notices.push(args),
  })
  return {
    conversationId,
    callId,
    api,
    asks,
    notices,
    live,
    call: (name, args, context) => gate({ name, arguments: args, id: callId }, api, context),
  }
}

const call = (name, args, id) =>
  fx.fauxAssistantMessage([fx.fauxToolCall(name, args, { id })], { stopReason: 'toolUse' })
const say = (text) => fx.fauxAssistantMessage([fx.fauxText(text)])

async function chat(
  prompt,
  {
    runId = `chat-${Math.random().toString(36).slice(2)}`,
    authority = R.createRunAuthority({ source: 'ui', attended: true }),
  } = {},
) {
  const events = [],
    asked = []
  await H.runAgent({
    req: { runId, prompt, settings, authority },
    emit: (event) => events.push(event),
    ctrl: {},
    hostCall: async (_kind, params) => {
      asked.push(params.text)
      return true
    },
  })
  return { events, asked, runId }
}

test('only a server-created run authority is trusted; serialized copies are not', () => {
  const authority = R.createRunAuthority({ source: 'ui', attended: true, instructions: 'saved', tools: ['auth_read'] })
  expect(R.trustedRunAuthority(authority)).toBe(authority)
  expect(R.trustedRunAuthority(JSON.parse(JSON.stringify(authority)))).toBeNull()
  expect(R.trustedRunAuthority({ ...authority, attended: false })).toBeNull()
  expect(() => R.createRunAuthority({})).toThrow('server authority source')
})

test('run authority survives in server-only storage and is reissued as trusted on restore', () => {
  const authority = R.createRunAuthority({
    source: 'schedule',
    attended: false,
    readOnly: true,
    instructions: 'saved rules',
    tools: ['auth_read'],
    program: { id: 'program-1', revision: 2, definitionHash: 'a'.repeat(64) },
  })
  R.persistRunAuthority(77, 'run-77', authority, { agentTools: ['auth_read'], planMode: true })
  const [restored] = R.storedRunAuthorities()
  expect(restored).toMatchObject({ conversationId: 77, runId: 'run-77', agentTools: ['auth_read'], planMode: true })
  expect(restored.authority).toEqual(authority)
  expect(R.trustedRunAuthority(restored.authority)).toBe(restored.authority)
  expect(R.trustedRunAuthority(JSON.parse(JSON.stringify(restored.authority)))).toBeNull()
  R.forgetRunAuthority(77)
  expect(R.storedRunAuthorities()).toEqual([])
})

test('chat ingress ignores the policy a client sends', () => {
  const req = I.prepareChatRequest(
    {
      prompt: 'hi',
      settings: { yolo: true },
      system: 'client instructions',
      instructions: 'client instructions',
      tools: ['auth_write'],
      authority: { source: 'self', attended: true, readOnly: false },
      remote: false,
      approved: true,
    },
    { settings },
  )
  expect(req.authority).toMatchObject({
    source: 'ui',
    attended: true,
    readOnly: false,
    instructions: null,
    tools: null,
  })
  expect(req.mode).toBe('chat')
  expect(req.settings.yolo).toBeUndefined()
  expect(req).not.toHaveProperty('approved')
})

test('local and remote requests receive distinct attendance and read-only authority', () => {
  const local = I.prepareChatRequest({ prompt: 'hi' }, { settings }).authority
  const remote = I.prepareChatRequest({ prompt: 'hi' }, { settings, remote: true, authenticated: true }).authority
  const anonymous = I.prepareChatRequest({ prompt: 'hi' }, { settings, remote: true }).authority
  expect(local).toMatchObject({ source: 'ui', attended: true, readOnly: false })
  expect(remote).toMatchObject({ source: 'remote', attended: false, readOnly: false })
  expect(anonymous).toMatchObject({ source: 'remote', attended: false, readOnly: true })
})

test('request memory returns the first run for a repeated request id', () => {
  const memory = I.createRequestMemory()
  expect(memory.duplicate('request-1')).toBeNull()
  memory.remember('request-1', 'run-1')
  expect(memory.duplicate('request-1')).toEqual({ ok: true, runId: 'run-1', duplicate: true })
  expect(memory.duplicate('request-2')).toBeNull()
})

test('the pre-tool memo authorizes the exact governed execution call and preserves its source', async () => {
  const h = gateFor('memo')
  expect(await h.call('auth_read', {})).toBeUndefined()
  const tool = B.toTool(B.registry.get('auth.read'))
  const result = await tool.execute({}, executionApi(h.api, h.callId), {})
  expect(JSON.parse(result.output[0].text)).toEqual({ n: 1 })
  expect(B.registry.effects(1)[0]).toMatchObject({ capability: 'auth.read', source: 'ui', status: 'done' })
})

test('capability_do asks and executes with its target policy, arguments, approval and source', async () => {
  P.setPolicy({ auth_write: 'ask' })
  const h = gateFor('routed')
  expect(await h.call('capability_do', { id: 'auth.write', args: { v: 'target' } })).toBeUndefined()
  expect(h.asks).toEqual(['The agent wants to: Write target.\nAllow it?'])
  const router = M.metaTools().find((tool) => tool.name === 'capability_do')
  const result = await router.execute({ id: 'auth.write', args: { v: 'target' } }, executionApi(h.api, h.callId), {})
  expect(JSON.parse(result.output[0].text)).toEqual({ written: 'target' })
  expect(world.writes).toEqual(['target'])
  expect(B.registry.effects(1)[0]).toMatchObject({
    capability: 'auth.write',
    args: { v: 'target' },
    source: 'ui',
    approvedBy: 'harness',
    status: 'done',
  })
})

test('a routed call cannot escape its target grant or target off policy', async () => {
  const denied = gateFor('grant', { agentTools: ['capability_do'] })
  expect((await denied.call('capability_do', { id: 'auth.write', args: { v: 'no' } })).block).toContain('target tool')
  expect(denied.asks).toEqual([])
  expect(world.writes).toEqual([])
  P.setPolicy({ auth_write: 'off' })
  const off = gateFor('off')
  expect((await off.call('capability_do', { id: 'auth.write', args: { v: 'no' } })).block).toContain('turned')
  expect(off.asks).toEqual([])
  expect(world.writes).toEqual([])
})

test('alwaysAsk survives yolo and unattended exceptions, and the refusal is audited', async () => {
  let asked = 0
  const yolo = gateFor('yolo', {
    yolo: true,
    ask: async () => {
      asked++
      return false
    },
  })
  expect((await yolo.call('auth_always', {})).block).toContain('did not allow')
  expect(asked).toBe(1)
  const unattended = gateFor('unattended', { unattended: true, attended: false })
  expect((await unattended.call('auth_always', {})).block).toContain('nobody is watching')
  expect(unattended.asks).toEqual([])
  const autoUnattended = gateFor('unattended-auto', { yolo: true, unattended: true, attended: false }, false)
  expect((await autoUnattended.call('auth_write', { v: 'never' })).block).toContain('nobody is watching')
  expect(autoUnattended.asks).toEqual([])
  expect(world.writes).toEqual([])
})

test('a quiet legacy write stays quiet unless its own policy explicitly asks', async () => {
  const quiet = gateFor('quiet')
  expect(await quiet.call('auth_legacy', {})).toBeUndefined()
  expect(quiet.asks).toEqual([])
  P.setPolicy({ auth_legacy: 'ask' })
  const asked = gateFor('legacy-ask')
  expect(await asked.call('auth_legacy', {})).toBeUndefined()
  expect(asked.asks).toEqual(['The agent wants to: use auth_legacy.\nAllow it?'])
})

test('plan and read-only modes use capability risk rather than approval wording', async () => {
  for (const mode of ['planMode', 'readOnly']) {
    const h = gateFor(mode, { [mode]: true })
    expect(await h.call('auth_read', {})).toBeUndefined()
    expect((await h.call('auth_write', { v: mode })).block).toContain(mode === 'planMode' ? 'Plan mode' : 'read-only')
    expect(h.asks).toEqual([])
  }
  expect(world.writes).toEqual([])
})

test('cancellation interrupts a pending approval through the Chord context', async () => {
  const controller = new AbortController()
  const h = gateFor('cancel-ask', {
    ask: async () => {
      controller.abort()
      return new Promise(() => {})
    },
  })
  await expect(h.call('auth_write', { v: 'never' }, { abortSignal: controller.signal })).rejects.toThrow('stopped')
  expect(world.writes).toEqual([])
  expect(h.api.memo(C.callAuthorityKey(h.callId), {})).resolves.toBeUndefined()
})

test('governed and adopted tools receive the execution context and its cancellation signal', async () => {
  const controller = new AbortController()
  let began
  const started = new Promise((resolve) => (began = resolve))
  world.started = began
  const h = gateFor('cancel-tool')
  await h.call('auth_cancel', {})
  const pending = B.toTool(B.registry.get('auth.cancel')).execute({}, executionApi(h.api, h.callId), {
    abortSignal: controller.signal,
  })
  await started
  controller.abort()
  const result = await pending
  expect(result.isError).toBe(true)
  expect(JSON.parse(result.output[0].text).error).toBe('stopped')

  const context = { abortSignal: new AbortController().signal }
  let seen
  const adopted = B.govern(
    defineTool({
      name: 'auth_adopt',
      description: 'Record the execution context.',
      parameters: Type.Object({}),
      replay: 'safe',
      execute: async (_args, _api, received) => {
        seen = received
        return { output: [{ type: 'text', text: 'ok' }] }
      },
    }),
    { risk: 'read', id: 'auth.adopt' },
  )
  const a = gateFor('adopt')
  await a.call('auth_adopt', {})
  await adopted.execute({}, executionApi(a.api, a.callId), context)
  expect(seen).toBe(context)
})

test('a script approved by the real gate runs only its exact inspected call plan', async () => {
  const raw = S.scriptTools()[0]
  const tool = B.govern(raw, { risk: 'exec', id: 'auth.script', legacy: true })
  const h = gateFor('script')
  const code = "const first = await zod.auth.read({}); await zod.auth.write({ v: 'approved' }); return first.n"
  expect(await h.call('routine_run', { code })).toBeUndefined()
  expect(h.asks[0]).toContain('Write approved')
  const result = await tool.execute({ code }, executionApi(h.api, h.callId), {})
  const body = JSON.parse(result.output[0].text)
  expect(body).toMatchObject({ ok: true, value: 2 })
  expect(world.reads).toBe(2)
  expect(world.writes).toEqual(['approved'])
  expect(B.registry.effects().findLast((effect) => effect.capability === 'auth.write')).toMatchObject({
    source: 'ui',
    approvedBy: 'harness',
  })
})

test('an invalid script reaches its precise tool error with no approved effects', async () => {
  const raw = S.scriptTools()[0]
  const tool = B.govern(raw, { risk: 'exec', id: 'auth.script', legacy: true })
  const h = gateFor('script-invalid', { agentTools: ['routine_run', 'auth_read'], readOnly: true })
  const args = { code: 'return await zod.nope.read({})' }
  expect(await h.call('routine_run', args)).toBeUndefined()
  expect(h.asks).toEqual([])
  const authority = await h.api.memo(C.callAuthorityKey(h.callId), {})
  expect(authority).toMatchObject({
    preapproved: true,
    tools: ['routine_run', 'auth_read'],
    readOnly: true,
    effects: [],
    scriptRoutines: [],
  })
  const result = await tool.execute(args, executionApi(h.api, h.callId), {})
  const body = JSON.parse(result.output[0].text)
  expect(result.isError).toBe(true)
  expect(body).toMatchObject({ ok: false, changes: [] })
  expect(body.error).toContain('zod.nope does not exist')
  expect(world.reads).toBe(0)
  expect(world.writes).toEqual([])
})

test('an unanswered approval keeps its timeout refusal and audit classification', async () => {
  let now = 1000
  const clock = spyOn(Date, 'now').mockImplementation(() => (now += 116000))
  try {
    const h = gateFor('timeout', { ask: async () => false })
    expect((await h.call('auth_write', { v: 'late' })).block).toContain('two minutes')
  } finally {
    clock.mockRestore()
  }
  expect(world.writes).toEqual([])
})

test('a call with no live server authority is refused and reported as a restart', async () => {
  const h = gateFor('restart')
  h.live.delete(h.conversationId)
  expect((await h.call('auth_read', {})).block).toContain('restarted')
  expect(h.notices[0][1]).toContain('restarted')
})

test('a script reaches a write target through the real Pi memo without bypassing its approval', async () => {
  faux.setResponses([
    call('routine_run', { code: "return await zod.auth.write({ v: 'pi-target' })" }, 'route-call'),
    say('done'),
  ])
  const result = await chat('write the target')
  expect(result.asked.length).toBe(1)
  expect(result.asked[0]).toContain('Write pi-target')
  expect(result.events.find((event) => event.kind === 'tool_end').patch.status).toBe('success')
  expect(world.writes).toEqual(['pi-target'])
  expect(B.registry.effects(5).find((e) => e.capability === 'auth.write')).toMatchObject({
    source: 'ui',
    approvedBy: 'harness',
  })
})

test('a read-only script uses the exact call-owned plan through the real Pi hook and execution APIs', async () => {
  faux.setResponses([call('routine_run', { code: 'return await zod.auth.read({})' }, 'script-call'), say('done')])
  const result = await chat('read in a script')
  expect(result.asked).toEqual([])
  expect(result.events.find((event) => event.kind === 'tool_end').patch.status).toBe('success')
  expect(world.reads).toBe(2)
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
