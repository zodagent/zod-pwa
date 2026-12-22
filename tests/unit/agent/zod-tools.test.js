// Zod changing itself in one call: zod_set / zod_setting / zod_routine, and the decision model reading their arguments (a setting from a named few, a value)
// off the request with no language model.
import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decisionsT1 } from '../../../src/engine/policy/t1-decisions.js'
import { buildStateView } from '../../../src/engine/state.js'
import { changeable, coerce, setSetting, zodTools } from '../../../src/server/agent/zod-tools.js'
import { SETTINGS } from '../../../src/shared/settings-catalog.js'

const base = mkdtempSync(join(tmpdir(), 'zod-self-')),
  own = join(base, 'own')
mkdirSync(join(base, 'workspace'), { recursive: true })
mkdirSync(own, { recursive: true })
afterAll(() => rmSync(base, { recursive: true, force: true }))
const file = () => JSON.parse(readFileSync(join(base, 'workspace', 'settings.json'), 'utf8'))
const by = (k) => SETTINGS.find((s) => s.key === k)

test('plain words become the value a setting takes', () => {
  expect(coerce(by('wallOn'), 'off')).toEqual({ value: false })
  expect(coerce(by('wallOn'), 'Show')).toEqual({ value: true })
  expect(coerce(by('wallOn'), 'maybe').error).toMatch(/on or off/)
  expect(coerce(by('appearance'), 'Light')).toEqual({ value: 'light' })
  expect(coerce(by('appearance'), 'purple').error).toMatch(/light, dark, auto/)
  expect(coerce(by('colorTheme'), 'forest at night')).toEqual({ value: 'calm forest at night' }) // a theme is a sentence: the nearest by words
})

test('zod_set writes settings.json through the same checks, and keeps what was there', () => {
  expect(setSetting('appearance', 'dark', base, own)).toMatchObject({ ok: true, now: 'dark' })
  expect(setSetting('wallOn', 'off', base, own)).toMatchObject({ ok: true, now: false })
  expect(file()).toMatchObject({ appearance: 'dark', wallOn: false })
  expect(setSetting('nothing', 'x', base, own).error).toMatch(/no setting/)
})

test("the settings that give the agent powers are the person's alone: not offered, not written", () => {
  expect(changeable().some((s) => s.key === 'yolo')).toBe(false)
  expect(setSetting('yolo', 'on', base, own).error).toMatch(/person/)
  expect(setSetting('permDangerous', 'allow', base, own).error).toMatch(/person/)
  expect(file().yolo).toBeUndefined()
})

test('the tools name their arguments as a choice among a few, so a decision model picks them', () => {
  const set = zodTools().find((t) => t.name === 'zod_set')
  expect(set.parameters.properties.setting.enum).toContain('appearance')
  expect(set.parameters.properties.setting.enum).not.toContain('yolo')
  expect(set.parameters.required).toEqual(['setting', 'value'])
  const routine = zodTools().find((t) => t.name === 'zod_routine')
  expect(routine.parameters.properties.action.enum).toEqual(['list', 'on', 'off', 'run'])
})

test('"make it light": the decision, the setting and the value are all choices, so Jev 1.16 (which cannot answer free text) does it with no language model', async () => {
  const tools = new Map(zodTools().map((t) => [t.name, t]))
  const calls = []
  const t1 = decisionsT1({
    baseUrl: 'https://x/v1',
    apiKey: 'k',
    model: 'typesafe/jev-1.16',
    tools: () => tools,
    fetchImpl: async (_u, init) => {
      const body = JSON.parse(init.body)
      calls.push(body)
      const q = body.questions
      // like typesafe/jev-1.16: choices and yes/no only; free text is a 400
      if (Object.values(q).some((x) => !['choice', 'noul'].includes(x.type)))
        return new Response(JSON.stringify({ error: { message: 'cannot answer extract_text' } }), { status: 400 })
      return new Response(
        JSON.stringify({
          answers: q.next
            ? { next: { type: 'choice', choice: 'zod_set', probabilities: { zod_set: 0.9 } } }
            : q.setting
              ? { setting: { type: 'choice', choice: 'appearance' } }
              : { value: { type: 'choice', choice: 'light' } },
        }),
      )
    },
  })
  const state = buildStateView({
    objective: 'make it light',
    shortlist: [{ id: 'zod_set', summary: 'Change one of Zod\u2019s own settings.', risk: 'write' }],
  })
  const r = await t1.decide({ state })
  expect(r.raw).toMatchObject({
    op: 'act',
    calls: [{ capability: 'zod_set', args: { setting: 'appearance', value: 'light' } }],
  })
  expect(calls).toHaveLength(3) // the decision, the setting, then its value: nothing wrote words
  expect(Object.keys(calls[1].questions.setting.criteria)).toContain('colorTheme')
  expect(Object.keys(calls[2].questions.value.criteria)).toEqual(['light', 'dark', 'auto']) // only the values of that setting
})

test('a decisions-only run reports what it did from its journal, with no language model writing', async () => {
  const { doneList } = await import('../../../src/server/agent/decision-host.js')
  const entries = [
    { kind: 'act', callId: 'a', capability: 'zod_set', args: {} },
    { kind: 'result', callId: 'a', ok: true, text: '{"ok":true,"setting":"appearance","now":"light"}' },
    { kind: 'act', callId: 'b', capability: 'zod_routine', args: {} },
    { kind: 'result', callId: 'b', ok: false, text: 'no routine "x"' },
  ]
  expect(doneList(entries)).toBe(
    'Done, step by step:\n✓ zod_set: {"ok":true,"setting":"appearance","now":"light"}\n✗ zod_routine: no routine "x"',
  )
  expect(doneList([])).toBe('Nothing needed doing.')
})

test('zod_ui builds a component from a sentence through the decision model, for any agent to show in the chat', async () => {
  const { composeFromWords } = await import('../../../src/server/agent/ui-compose.js')
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const body = await req.json()
      const bad = Object.values(body.questions).find((q) => !['choice', 'noul'].includes(q.type))
      if (bad) return new Response('{"error":{"message":"cannot answer"}}', { status: 400 })
      return Response.json({
        answers: body.questions.kind
          ? { kind: { choice: 'data' }, source: { choice: 'usage.chats' }, view: { choice: 'ranked' } }
          : {},
      })
    },
  })
  try {
    const settings = {
      llmBaseUrl: `http://127.0.0.1:${server.port}/v1`,
      llmModel: 'typesafe/jev-1.16',
      llmApiKey: 'k',
      decisionApi: 'decisions',
    }
    const r = await composeFromWords('show my busiest chats as a ranking', settings)
    expect(r).toMatchObject({ ok: true, spec: { kind: 'data', source: 'usage.chats', view: 'ranked' } })
    expect((await composeFromWords('', settings)).ok).toBe(false)
    const tool = zodTools().find((t) => t.name === 'zod_ui')
    expect(tool.replay).toBe('safe')
    expect(tool.parameters.required).toEqual(['request'])
  } finally {
    server.stop(true)
  }
})
