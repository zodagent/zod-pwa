import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// the harness reads its paths when it loads, so they are set first, and never point at the real ~/.zodagent
const dir = mkdtempSync(join(tmpdir(), 'zod-agent-test-'))
const was = { ZOD_AGENT_DB: process.env.ZOD_AGENT_DB, ZOD_DATA_DIR: process.env.ZOD_DATA_DIR }
process.env.ZOD_AGENT_DB = join(dir, 'agent')
process.env.ZOD_DATA_DIR = join(dir, 'data')

let H, faux, fx, db, createRunAuthority
const settings = { llmBaseUrl: 'http://faux.local/v1', llmModel: 'faux-1', llmApiKey: '' }

beforeAll(async () => {
  db = await import('../../../src/server/core/settings.js')
  fx = await import('../../helpers/faux.js')
  H = await (await import('../../helpers/agent-under-test.js')).loadAgent()
  ;({ createRunAuthority } = await import('../../../src/server/agent/run-authority.js'))
  faux = fx.fauxProvider({ provider: 'custom', models: [{ id: 'faux-1' }] })
  H.__useProvider(() => faux.provider)
})
afterAll(async () => {
  await H.closeAgent()
  rmSync(dir, { recursive: true, force: true })
})

const call = (name, args, id) =>
  fx.fauxAssistantMessage([fx.fauxToolCall(name, args, { id })], { stopReason: 'toolUse' })
const say = (t) => fx.fauxAssistantMessage([fx.fauxText(t)])
async function chat(
  prompt,
  {
    runId = `chat-${Math.random().toString(36).slice(2)}`,
    approve = false,
    authority = createRunAuthority({ source: 'ui', attended: true }),
  } = {},
) {
  const events = [],
    asked = []
  await H.runAgent({
    req: { runId, prompt, settings, authority },
    emit: (e) => events.push(e),
    ctrl: {},
    hostCall: async (_c, p) => {
      asked.push(p.text)
      return approve
    },
  })
  return {
    events,
    asked,
    runId,
    text: events
      .filter((e) => e.kind === 'token')
      .map((e) => e.text)
      .join(''),
    tools: events.filter((e) => e.kind === 'tool_start').map((e) => e.run.args.tool),
  }
}

test('a question is answered from a tool call, streamed into the chat', async () => {
  faux.setResponses([call('files_list', { path: 'workspace' }, 'c1'), say('You have no chats yet.')])
  const r = await chat('what chats do I have?')
  expect(r.tools).toEqual(['files_list'])
  expect(r.text).toContain('You have no chats yet.')
  expect(r.events.some((e) => e.kind === 'tool_end' && e.patch.status === 'success')).toBe(true)
  expect(r.asked).toEqual([]) // reading asks nobody
})

const memFile = () => join(process.env.ZOD_DATA_DIR, 'workspace', 'memory', 'm1.md')
const write = () => call('files_write', { path: 'workspace/memory/m1.md', content: 'x' }, 'c1')

test('a change asks first: a no leaves it as it was', async () => {
  db.saveSettings(settings)
  faux.setResponses([write(), say('You did not allow it.')])
  const r = await chat('remember x', { approve: false })
  expect(r.asked.length).toBe(1)
  expect(r.asked[0]).toMatch(/Write the file workspace\/memory\/m1.md/)
  expect(existsSync(memFile())).toBe(false)
})

test('approving lets the same call make the change', async () => {
  faux.setResponses([write(), say('Done.')])
  const r = await chat('remember x', { approve: true })
  expect(r.asked.length).toBe(1)
  expect(readFileSync(memFile(), 'utf8')).toBe('x')
  rmSync(memFile())
})

test('an unattended (scheduled) run is never allowed what needs approval, and nobody is asked', async () => {
  db.saveSettings(settings)
  faux.setResponses([write(), say('Not changed.')])
  const r = await chat('remember x', {
    runId: 'cronrun-test-1',
    approve: true,
    authority: createRunAuthority({ source: 'schedule', attended: false }),
  })
  expect(r.asked).toEqual([])
  expect(existsSync(memFile())).toBe(false)
})

test('a run id never decides whether a person is watching', async () => {
  db.saveSettings(settings)
  faux.setResponses([write(), say('Done.')])
  const r = await chat('remember x', { runId: 'cronrun-attended', approve: true })
  expect(r.asked).toHaveLength(1)
  expect(existsSync(memFile())).toBe(true)
  rmSync(memFile())
})

test('a chat keeps one conversation, so the next message has the earlier ones', async () => {
  faux.setResponses([say('first')])
  const a = await chat('hello', { runId: 'keep-1' })
  let sawEarlier = false
  faux.setResponses([
    (context) => {
      sawEarlier = JSON.stringify(context.messages).includes('hello')
      return say('second')
    },
  ])
  await chat('and again', { runId: 'keep-1' })
  expect(a.text).toContain('first')
  expect(sawEarlier).toBe(true)
})

test('a routine is made as a file; the file is not approved until the person approves it', async () => {
  const source = '// daily 08:30 — run the overdue orders check\nasync () => 7'
  faux.setResponses([
    call('files_write', { path: 'workspace/routines/daily-overdue.js', content: source }, 'c1'),
    say('Scheduled.'),
  ])
  await chat('every morning at 8:30 run the overdue orders check', { approve: true })
  const routines = await import('../../../src/server/schedules/routines.js')
  expect(routines.get('daily-overdue')).toMatchObject({
    when: 'daily 08:30',
    what: 'run the overdue orders check',
    enabled: true,
  })
  expect(routines.isApproved('daily-overdue', routines.get('daily-overdue').source)).toBe(false)
  routines.remove('daily-overdue')
})

test('a run cut off by a restart is claimed again, and its answer streams into the bubble it was cut off in', async () => {
  const { getRun, updateRun } = await import('../../../src/server/chat/chat-files.js')
  const { agentConfig } = await import('../../../src/server/agent/provider.js')
  const broadcasts = []
  // the hub a window talks to: the run being answered is what makes the meter, the spinner and Stop see it
  H.setAgentHub({
    broadcastChat: (message) => broadcasts.push(message),
    resumeActive: (runId) => {
      broadcasts.push({ type: 'claim', runId })
      return () => broadcasts.push({ type: 'release', runId })
    },
  })
  // the model never answers: the run is in flight when the process stops
  faux.setResponses([
    (_ctx, opts) =>
      new Promise((_, reject) =>
        opts?.signal?.addEventListener('abort', () => reject(new Error('the process stopped')), { once: true }),
      ),
  ])
  const runId = 'resume-2'
  const cut = H.runAgent({
    req: {
      runId,
      prompt: 'how are we doing?',
      settings,
      authority: createRunAuthority({ source: 'ui', attended: true }),
    },
    emit: () => {},
    ctrl: {},
    hostCall: async () => false,
  }).catch(() => {})
  await new Promise((r) => setTimeout(r, 400))
  await H.closeAgent() // the stop
  await Promise.race([cut, new Promise((r) => setTimeout(r, 500))])
  // the chat file as the restart leaves it: the reply the stop cut off, marked Interrupted
  updateRun(
    runId,
    (run) => {
      run.messages.push({
        mid: 'cut-mid',
        role: 'assistant',
        text: 'half an answer',
        streaming: false,
        error: { type: 'api', message: 'Interrupted', hint: 'The server restarted before this reply finished.' },
        time: '10:00 AM',
        senderId: 'assistant',
        senderName: 'Zod',
      })
    },
    { create: true },
  )
  faux.setResponses([say('Carried on after the restart.')])
  await H.getAgent(agentConfig(settings)) // the restart: the run is claimed before it is resumed, so nothing it says is missed
  const until = async (hit, ms = 10000) => {
    const at = Date.now()
    while (!hit() && Date.now() - at < ms) await new Promise((r) => setTimeout(r, 50))
    return hit()
  }
  const mine = () => broadcasts.filter((m) => m.runId === runId)
  expect(await until(() => mine().some((m) => m.type === 'claim'))).toBe(true)
  expect(await until(() => mine().some((m) => m.type === 'release'))).toBe(true) // the run went on and finished on its own
  const kinds = mine().flatMap((m) => (m.event ? [m.event.kind] : []))
  expect(kinds).toContain('msg_start')
  expect(kinds).toContain('msg_end')
  expect(mine().find((m) => m.event?.kind === 'msg_start').event.msg.mid).toBe('cut-mid') // that bubble, not a second one
  // the chat file is written on its own flush, so it is waited for rather than read at once
  expect(
    await until(() => getRun(runId)?.messages.some((m) => m.mid === 'cut-mid' && /Carried on after/.test(m.text))),
  ).toBe(true)
  const said = getRun(runId).messages.find((m) => m.mid === 'cut-mid')
  expect(said.text).toContain('Carried on after the restart.')
  expect(said.error).toBeUndefined()
  H.setAgentHub(null)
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
