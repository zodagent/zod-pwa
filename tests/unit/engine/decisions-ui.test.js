// The harness uses Jev for what it shows the person: when it needs them, it asks with a form the decision model composed; when they asked to see their own
// data, it answers with a view. Both are typed questions on the Decisions API; a failure falls back to words, as before.
import { expect, test } from 'bun:test'
import { composeUi, decisionsT1, questionsFor } from '../../../src/engine/policy/t1-decisions.js'
import { buildStateView } from '../../../src/engine/state.js'

const tools = new Map([['terminal_list', { name: 'terminal_list', parameters: { type: 'object', properties: {} } }]])
const view = (objective) =>
  buildStateView({ objective, shortlist: [{ id: 'terminal_list', summary: 'List running commands.', risk: 'read' }] })
const reply = (answers) =>
  new Response(JSON.stringify({ model: 'm', answers, usage: { input_tokens: 10, output_tokens: 0 } }))

/** A fake Decisions API: the first request is the harness's own question, a later one that asks for a component is answered by `ui`. */
function fake(next, ui) {
  const seen = []
  return {
    seen,
    t1: decisionsT1({
      baseUrl: 'https://x/v1',
      apiKey: 'k',
      model: 'typesafe/jev-1.16',
      tools: () => tools,
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(init.body)
        seen.push(body)
        return body.questions.next ? reply(next) : ui instanceof Error ? new Response('no', { status: 500 }) : reply(ui)
      },
    }),
  }
}

test('the control choices include showing the person their data', () => {
  expect(Object.keys(questionsFor(view('x')).next.criteria)).toContain('show')
})

test('a run that needs the person still asks in words: Jev answers choices, it cannot write the questions', async () => {
  const { t1 } = fake(
    { next: { type: 'choice', choice: 'terminal_list' }, needs_person: { type: 'noul', noul: 0.95 } },
    { kind: { choice: 'form' } },
  )
  const r = await t1.decide({ state: view('save my notes'), signal: undefined })
  expect(r.raw.op).toBe('ask')
  expect(r.raw.ui).toBeUndefined() // there are no named parts to type: the words are the writer's
  expect(r.raw.text).toMatch(/little more/)
})

test('"show" answers with a view of the person\'s data, composed by the decision model', async () => {
  const { t1, seen } = fake(
    { next: { type: 'choice', choice: 'show', probabilities: { show: 0.8 } } },
    { kind: { choice: 'data' }, source: { choice: 'usage.weekday' }, view: { choice: 'bars' } },
  )
  const r = await t1.decide({ state: view('show my messages by day'), signal: undefined })
  expect(r.raw).toMatchObject({
    op: 'finish',
    status: 'done',
    ui: { kind: 'data', source: 'usage.weekday', view: 'bars' },
  })
  expect(r.raw.say).toBe('Here is messages by day.')
  expect(Object.keys(seen.find((b) => !b.questions.next).questions)).toEqual(['kind', 'source', 'view']) // only the data questions are asked, all choices
})

test('composeUi returns null for a source that is not in the catalog', async () => {
  const cfg = {
    baseUrl: 'https://x/v1',
    model: 'm',
    fetchImpl: async () =>
      reply({ title: { value: 't' }, source: { choice: 'secrets.all' }, view: { choice: 'bars' } }),
  }
  expect(await composeUi(cfg, view('show secrets'), 'data')).toBeNull()
})

/** A fake Jev with a per-test answer function and the harness's callbacks (what a writer listed, whether anyone can write, the last result). */
function t1With(cfgExtra, answers) {
  const seen = []
  return {
    seen,
    t1: decisionsT1({
      baseUrl: 'https://x/v1',
      apiKey: 'k',
      model: 'typesafe/jev-1.16',
      tools: () => tools,
      ...cfgExtra,
      fetchImpl: async (_u, init) => {
        const body = JSON.parse(init.body)
        seen.push(body)
        return reply(answers(body.questions))
      },
    }),
  }
}

test('a run that needs the person: a writer lists what is missing, and the decision model builds the form from it', async () => {
  const { t1, seen } = t1With({ writeAsk: async () => 'their name, the date, how many people' }, (q) =>
    q.next
      ? { next: { type: 'choice', choice: 'terminal_list' }, needs_person: { type: 'noul', noul: 0.95 } }
      : q.kind
        ? { kind: { choice: 'form' }, j0_1: { type: 'noul', noul: 0.1 }, j0_2: { type: 'noul', noul: 0.1 } }
        : { t1: { choice: 'text' }, t2: { choice: 'date' }, t3: { choice: 'number' } },
  )
  const r = await t1.decide({ state: view('book a table'), signal: undefined })
  expect(r.raw.op).toBe('ask')
  expect(r.raw.ui.fields.map((f) => [f.label, f.type])).toEqual([
    ['Their name', 'text'],
    ['The date', 'date'],
    ['How many people', 'number'],
  ])
  expect(seen.every((b) => Object.values(b.questions).every((x) => ['choice', 'noul'].includes(x.type)))).toBe(true)
})

test("when nobody can write the arguments, the person fills in the tool's own argument list", async () => {
  const hard = new Map([
    [
      'write_it',
      {
        name: 'write_it',
        description: 'Write a file',
        parameters: {
          type: 'object',
          properties: { path: { type: 'string' }, code: { type: 'string' } },
          required: ['path', 'code'],
        },
      },
    ],
  ])
  const { t1 } = t1With({ canWrite: () => false, tools: () => hard }, () => ({
    next: { type: 'choice', choice: 'write_it', probabilities: { write_it: 0.9 } },
  }))
  const state = buildStateView({
    objective: 'write the file',
    shortlist: [{ id: 'write_it', summary: 'Write a file.', risk: 'write' }],
  })
  const r = await t1.decide({ state, signal: undefined })
  expect(r.raw.op).toBe('ask')
  expect(r.raw.ui.fields.map((f) => [f.label, f.type])).toEqual([
    ['Path', 'text'],
    ['Code', 'longtext'],
  ])
})

test('values a step collected are shown as the view the decision model picks', async () => {
  const { t1 } = t1With({ lastResult: () => '[{"name":"a.js","size":120},{"name":"b.js","size":80}]' }, (q) =>
    q.next
      ? { next: { type: 'choice', choice: 'show', probabilities: { show: 0.9 } } }
      : { view: { choice: 'ranked' } },
  )
  const r = await t1.decide({ state: view('show the sizes'), signal: undefined })
  expect(r.raw).toMatchObject({ op: 'finish', status: 'done', ui: { kind: 'data', source: 'rows', view: 'ranked' } })
  expect(r.raw.ui.rows).toEqual([
    { label: 'a.js', value: 120 },
    { label: 'b.js', value: 80 },
  ])
})

test('"show" can make a dashboard: the decision model says data or dashboard, then each part\'s source and view', async () => {
  const { t1, seen } = t1With({}, (q) =>
    q.next
      ? { next: { type: 'choice', choice: 'show', probabilities: { show: 0.9 } } }
      : q.kind
        ? { kind: { choice: 'dashboard' } }
        : {
            s1: { choice: 'usage.weekday' },
            v1: { choice: 'columns' },
            s2: { choice: 'routines.list' },
            v2: { choice: 'table' },
          },
  )
  const r = await t1.decide({
    state: view('my week: messages by weekday as columns, each routine as a table'),
    signal: undefined,
  })
  expect(r.raw.ui.kind).toBe('dashboard')
  expect(r.raw.ui.panels.map((p) => [p.source, p.view])).toEqual([
    ['usage.weekday', 'columns'],
    ['routines.list', 'table'],
  ])
  expect(Object.keys(seen.find((b) => b.questions.kind).questions.kind.criteria)).toEqual(['data', 'dashboard']) // a form is not on offer when the person wants to see data
})
