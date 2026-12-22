// Jev composes components for the chat. A decision model answers choices and yes/no, not free text: it decides the structure (which component, which chunks of
// the sentence are alternatives of one question, what kind of answer each question takes, which data and how drawn) and the words are the person's own
// (shared/ui-questions.js). The spec is checked against the catalog.
import { expect, test } from 'bun:test'
import { specFromAnswers, uiAnswer, uiQuestion } from '../../src/server/agent/ui-compose.js'
import { formFromSchema, rowsFromText, sectionsOf, titleOf } from '../../src/shared/ui-questions.js'
import { answersText, FIELD_TYPES, SOURCES, VIEWS, validateSpec } from '../../src/shared/ui-spec.js'

const ask = (words) => new Request(`http://x/api/ui?words=${encodeURIComponent(words)}`)

test('a sentence is cut into sections and chunks where the person put commas, "and", colons and semicolons', () => {
  expect(sectionsOf('ask me my name and age')).toEqual([{ head: '', chunks: ['my name', 'age'] }])
  expect(sectionsOf('plan a weekend: where, how many people, budget')).toEqual([
    { head: 'plan a weekend', chunks: ['where', 'how many people', 'budget'] },
  ])
  const s = sectionsOf('about you: name, age; the trip: where to, nights')
  expect(s.map((x) => x.head)).toEqual(['you', 'the trip']) // the leading "about" belongs to the ask
  expect(s[1].chunks).toEqual(['where to', 'nights'])
  expect(titleOf('plan a weekend: where, how many people')).toBe('Plan a weekend')
  expect(titleOf('ask me my name')).toBe('A few questions')
})

test('only choices and yes/no are asked: the component, which chunks are alternatives, the kind of answer of each question', () => {
  const plan = uiQuestion('ask me my favourite colour: red, green or blue', 'typesafe/jev')
  expect(Object.keys(plan.questions)).toEqual(['kind', 'j0_1', 'source', 'view']) // red, then "green or blue"
  expect(plan.questions.j0_1.type).toBe('noul')
  const types = uiQuestion('x', 'm', { step: 'types', groups: [['red', 'green', 'blue']] })
  expect(Object.keys(types.questions)).toEqual(['t1'])
  expect(Object.keys(types.questions.t1.criteria)).toEqual(Object.keys(FIELD_TYPES))
  expect(Object.keys(FIELD_TYPES)).toEqual(
    expect.arrayContaining(['longtext', 'rating', 'date', 'time', 'multi', 'slider']),
  )
  expect(Object.keys(uiQuestion('x', 'm', { only: 'data' }).questions)).toEqual(['source', 'view'])
  for (const q of Object.values(plan.questions)) expect(['choice', 'noul']).toContain(q.type)
})

test('a data view needs a source from the catalog; anything else is dropped', () => {
  expect(
    specFromAnswers(
      { kind: { choice: 'data' }, source: { choice: 'usage.weekday' }, view: { choice: 'stats' } },
      undefined,
      'show my messages by day',
    ),
  ).toMatchObject({
    kind: 'data',
    source: 'usage.weekday',
    view: 'stats',
    title: 'Messages by day',
  })
  expect(
    specFromAnswers({ kind: { choice: 'data' }, source: { choice: 'secrets.all' }, view: { choice: 'bars' } }),
  ).toBeNull()
  expect(specFromAnswers({ kind: { choice: 'other' } })).toBeNull()
  expect(validateSpec({ kind: 'form', fields: [{ label: 'x', type: 'script' }] })).toBeNull()
  expect(validateSpec({ kind: 'form', fields: [{ label: 'pick', type: 'choice', options: ['one'] }] })).toBeNull()
})

test('a slider gets a sane scale, a form may have twelve fields in sections, and its answers go back as one line', () => {
  const spec = validateSpec({
    kind: 'form',
    title: 'Trip',
    fields: [
      { label: 'Days', type: 'slider', min: 5, max: 2 },
      { label: 'Insurance', type: 'yesno' },
      { label: 'Add-ons', type: 'multi', options: ['bag', 'meal'] },
    ],
  })
  expect(spec.fields[0]).toMatchObject({ min: 5, max: 15, step: 1 })
  expect(answersText(spec, { f1: 7, f2: true, f3: ['bag', 'meal'] })).toBe(
    'Trip: Days 7; Insurance yes; Add-ons bag, meal',
  )
  const long = validateSpec({
    kind: 'form',
    fields: Array.from({ length: 15 }, (_, i) => ({
      label: `Q${i}`,
      type: 'text',
      ...(i === 0 ? { section: 'First part' } : {}),
    })),
  })
  expect(long.fields).toHaveLength(12)
  expect(long.fields[0].section).toBe('First part')
})

/** A fake Jev: choices and yes/no only (a free-text question is a 400, as with typesafe/jev-1.16); `answer(questions)` gives the answers. */
function fakeJev(answer) {
  const seen = []
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      if (!new URL(req.url).pathname.endsWith('/decisions')) return new Response('no', { status: 404 })
      const body = await req.json()
      seen.push({ auth: req.headers.get('authorization'), body })
      const bad = Object.values(body.questions).find((q) => !['choice', 'noul'].includes(q.type))
      if (bad)
        return new Response(JSON.stringify({ error: { message: `typesafe/jev-1.16 cannot answer ${bad.type}` } }), {
          status: 400,
        })
      return Response.json({ answers: answer(body) })
    },
  })
  return {
    server,
    seen,
    settings: {
      llmBaseUrl: `http://127.0.0.1:${server.port}/v1`,
      llmModel: 'typesafe/jev-1.16',
      llmApiKey: 'sk-test-key',
      decisionApi: 'decisions',
    },
  }
}
const no = { type: 'noul', noul: 0.1 }
const yesA = { type: 'noul', noul: 0.9 }

test('a form: Jev says which chunks are alternatives, then the kind of each question; two requests, the saved key', async () => {
  const { server, seen, settings } = fakeJev((b) =>
    b.questions.kind
      ? { kind: { choice: 'form' }, j0_1: yesA, j0_2: no }
      : { t1: { choice: 'multi' }, t2: { choice: 'number' } },
  )
  try {
    const r = await uiAnswer(
      ask('ask me which days I am free: Monday, Tuesday or Friday, and how many hours'),
      settings,
    )
    expect(r.ok).toBe(true)
    expect(r.spec.fields.map((f) => [f.label, f.type])).toEqual([
      ['Which days I am free', 'multi'],
      ['How many hours', 'number'],
    ])
    expect(r.spec.fields[0].options).toEqual(['Monday', 'Tuesday', 'Friday'])
    expect(seen).toHaveLength(2)
    expect(seen[0].auth).toBe('Bearer sk-test-key')
    expect(Object.keys(seen[1].body.questions)).toEqual(['t1', 't2'])
  } finally {
    server.stop(true)
  }
})

test('a long form in sections: each section keeps its heading, and every kind of answer can come out', async () => {
  const { server, settings } = fakeJev((b) =>
    b.questions.kind
      ? { kind: { choice: 'form' } } // every later chunk is its own question
      : {
          t1: { choice: 'text' },
          t2: { choice: 'date' },
          t3: { choice: 'rating' },
          t4: { choice: 'longtext' },
          t5: { choice: 'time' },
        },
  )
  try {
    const r = await uiAnswer(ask('about you: name, birthday; the visit: how was it, tell us more, what time'), settings)
    expect(r.ok).toBe(true)
    expect(r.spec.fields.map((f) => [f.label, f.type, f.section || ''])).toEqual([
      ['Name', 'text', 'You'],
      ['Birthday', 'date', ''],
      ['How was it', 'rating', 'The visit'],
      ['Tell us more', 'longtext', ''],
      ['What time', 'time', ''],
    ])
  } finally {
    server.stop(true)
  }
})

test('it shows data from a sentence: the decision model picks the source and the view', async () => {
  const { server, settings } = fakeJev(() => ({
    kind: { choice: 'data' },
    source: { choice: 'usage.chats' },
    view: { choice: 'table' },
  }))
  try {
    const r = await uiAnswer(ask('show my busiest chats as a table'), settings)
    expect(r.spec).toMatchObject({ kind: 'data', source: 'usage.chats', view: 'table', title: 'Busiest chats' })
  } finally {
    server.stop(true)
  }
})

test('it says what is wrong instead of guessing: no words, a chat-only model', async () => {
  expect((await uiAnswer(ask(''), {})).ok).toBe(false)
  const r = await uiAnswer(ask('ask me something'), {
    llmBaseUrl: 'http://127.0.0.1:9/v1',
    llmModel: 'some/chat',
    decisionApi: 'chat',
  })
  expect(r.ok).toBe(false)
  expect(r.error).toContain('Decisions API')
})

test("the catalog offers many sources and views of the person's data, each one that can be chosen is valid", () => {
  expect(Object.keys(VIEWS)).toEqual(
    expect.arrayContaining(['stats', 'bars', 'ranked', 'columns', 'line', 'heat', 'table', 'list']),
  )
  expect(Object.keys(SOURCES)).toEqual(
    expect.arrayContaining([
      'usage.daily',
      'usage.hours',
      'usage.heat',
      'chats.recent',
      'routines.list',
      'connectors.list',
      'notifications.levels',
    ]),
  )
  for (const source of Object.keys(SOURCES).filter((k) => k !== 'rows'))
    for (const view of Object.keys(VIEWS))
      expect(validateSpec({ kind: 'data', source, view })).toMatchObject({ kind: 'data', source, view })
  const q = uiQuestion('show it', 'm', { only: 'data' }).questions
  expect(Object.keys(q.source.criteria)).toEqual(Object.keys(SOURCES).filter((k) => k !== 'rows')) // values the assistant gathered travel with the spec: they are not a source to pick
  expect(Object.keys(q.view.criteria)).toEqual(Object.keys(VIEWS))
})

test('values a step collected become rows to draw, and a spec can carry them', () => {
  expect(rowsFromText('[{"name":"a.js","size":120},{"name":"b.js","size":80},{"name":"c.js","size":10}]')).toEqual([
    { label: 'a.js', value: 120 },
    { label: 'b.js', value: 80 },
    { label: 'c.js', value: 10 },
  ])
  expect(rowsFromText('{"mon":3,"tue":5}')).toEqual([
    { label: 'mon', value: 3 },
    { label: 'tue', value: 5 },
  ])
  expect(rowsFromText('[4,9,2]').map((r) => r.value)).toEqual([4, 9, 2])
  expect(rowsFromText('just words')).toBeNull()
  expect(rowsFromText('[{"name":"only one","n":1}]')).toBeNull()
  const spec = validateSpec({
    kind: 'data',
    source: 'rows',
    view: 'ranked',
    title: 'Sizes',
    rows: [
      { label: 'a', value: 2 },
      { label: '', value: 1 },
      { label: 'b', value: 'x' },
    ],
  })
  expect(spec.rows).toEqual([{ label: 'a', value: 2 }])
  expect(validateSpec({ kind: 'data', source: 'rows', view: 'bars', rows: [] })).toBeNull()
})

test("a tool's own argument list is a form: its names, types and options", () => {
  const f = formFromSchema('files_write', {
    type: 'object',
    properties: {
      path: { type: 'string' },
      content: { type: 'string' },
      overwrite: { type: 'boolean' },
      mode: { type: 'string', enum: ['text', 'binary'] },
      retries: { type: 'integer' },
    },
    required: ['path', 'content'],
  })
  expect(f.title).toBe('Details for files write')
  expect(f.fields.map((x) => [x.label, x.type])).toEqual([
    ['Path', 'text'],
    ['Content', 'longtext'],
    ['Overwrite (optional)', 'yesno'],
    ['Mode (optional)', 'choice'],
    ['Retries (optional)', 'number'],
  ])
  expect(f.fields[3].options).toEqual(['text', 'binary'])
  expect(formFromSchema('x', { type: 'object', properties: {} })).toBeNull()
})

test("a dashboard: several views of the person's data, each with the source and the view the decision model chose", async () => {
  const { server, seen, settings } = fakeJev((b) =>
    b.questions.kind
      ? { kind: { choice: 'dashboard' } }
      : {
          s1: { choice: 'usage.weekday' },
          v1: { choice: 'columns' },
          s2: { choice: 'routines.list' },
          v2: { choice: 'table' },
          s3: { choice: 'secrets.all' },
          v3: { choice: 'bars' },
        },
  )
  try {
    const r = await uiAnswer(
      ask('my week: messages by weekday as columns, each routine as a table, nothing real as bars'),
      settings,
    )
    expect(r.ok).toBe(true)
    expect(r.spec.kind).toBe('dashboard')
    expect(r.spec.title).toBe('My week')
    expect(r.spec.panels.map((p) => [p.title, p.source, p.view])).toEqual([
      ['Messages by weekday', 'usage.weekday', 'columns'],
      ['Each routine', 'routines.list', 'table'],
    ]) // a part whose source is not in the catalog is dropped
    expect(seen).toHaveLength(2)
    expect(Object.keys(seen[1].body.questions)).toEqual(['s1', 'v1', 's2', 'v2', 's3', 'v3'])
  } finally {
    server.stop(true)
  }
  expect(validateSpec({ kind: 'dashboard', panels: [{ source: 'usage.chats', view: 'bars' }] })).toBeNull() // one part is not a dashboard
})
