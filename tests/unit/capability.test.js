// The capability kernel: one declaration, one pipeline (validate, decide, ask, run, record), derived tools. Pure where it can be.
import { expect, test } from 'bun:test'
import { adopt, approvalOf, govern, toTool } from '../../src/server/capability/bridge.js'
import {
  createRegistry,
  defineCapability,
  fromMcp,
  lintDefinition,
  toJsonSchema,
  validate,
} from '../../src/shared/capability/kernel.js'
import { callAuthorityKey } from '../../src/shared/tool-authority.js'
import { overlapLint, toMcp } from './capability-contract.js'

const echo = (over = {}) =>
  defineCapability({
    id: 'demo.echo',
    summary: 'Say back what was sent.',
    input: { text: 'string', times: 'number?', mode: 'enum:plain|loud?' },
    risk: 'read',
    run: (a) => a.text.repeat(a.times ?? 1),
    ...over,
  })
const write = (over = {}) =>
  defineCapability({
    id: 'demo.save',
    summary: 'Save a note.',
    input: { title: 'string', token: 'string?' },
    risk: 'write',
    secret: ['token'],
    confirm: (a) => `Save "${a.title}"`,
    plan: (a) => ({ would: `save ${a.title}` }),
    run: (a) => ({ saved: a.title }),
    ...over,
  })

const approvedApi = async (name) => {
  const callId = `call-${name}`
  const memo = new Map()
  const api = { callId, memo: async (...args) => (args.length === 2 ? memo.get(args[0]) : memo.set(args[0], args[1])) }
  await api.memo(callAuthorityKey(callId), { callId, tool: name, targetTool: name, preapproved: true }, undefined)
  return api
}

test('inputs are checked by their kinds and the error says what to send instead', () => {
  const input = { n: 'number', on: 'boolean', tags: 'list', mode: 'enum:a|b', note: 'string?' }
  expect(validate(input, { n: '3', on: true, tags: 'x, y', mode: 'a' })).toEqual({
    ok: true,
    value: { n: 3, on: true, tags: ['x', 'y'], mode: 'a' },
  })
  expect(validate(input, { n: 'lots', on: true, tags: [], mode: 'a' }).error).toContain('takes a number')
  expect(validate(input, { n: 1, on: 'yes', tags: [], mode: 'a' }).error).toContain('true or false') // text is never a boolean
  expect(validate(input, { n: 1, on: true, tags: [], mode: 'c' }).error).toContain('a | b')
  expect(validate(input, { on: true, tags: [], mode: 'a' }).error).toContain('n is needed')
  expect(validate({ json: { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] } }, {}).error).toBe(
    'missing q',
  )
  expect(toJsonSchema({ q: 'string', n: 'number?', m: 'enum:a|b' })).toEqual({
    type: 'object',
    properties: { q: { type: 'string' }, n: { type: 'number' }, m: { type: 'string', enum: ['a', 'b'] } },
    required: ['q', 'm'],
    additionalProperties: false,
  })
})

test('adopted and MCP JSON Schemas enforce types, enums, nested objects, ranges and additional properties', async () => {
  const schema = {
    type: 'object',
    properties: {
      name: { type: 'string' },
      mode: { type: 'string', enum: ['read', 'write'] },
      nested: {
        type: 'object',
        properties: { count: { type: 'integer', minimum: 1, maximum: 3 } },
        required: ['count'],
        additionalProperties: false,
      },
    },
    required: ['name', 'mode', 'nested'],
    additionalProperties: false,
  }
  const valid = { name: 'demo', mode: 'read', nested: { count: 2 } }
  const invalid = [
    [{ ...valid, name: 1 }, 'name'],
    [{ ...valid, mode: 'delete' }, 'mode'],
    [{ ...valid, nested: 'not an object' }, 'nested'],
    [{ ...valid, nested: { count: '2' } }, 'nested.count'],
    [{ ...valid, nested: { count: 0 } }, 'nested.count'],
    [{ ...valid, nested: { count: 4 } }, 'nested.count'],
    [{ ...valid, extra: true }, 'extra'],
    [{ ...valid, nested: { count: 2, extra: true } }, 'extra'],
  ]
  let runs = 0
  const adopted = adopt(
    {
      name: 'adopted_schema',
      parameters: schema,
      execute: async (args) => {
        runs++
        return args
      },
    },
    { risk: 'read' },
  )
  const mcp = fromMcp({
    server: 'schema-test',
    tool: { name: 'checked', inputSchema: schema, annotations: { readOnlyHint: true } },
    call: async (args) => {
      runs++
      return args
    },
  })
  for (const cap of [adopted, mcp]) {
    const reg = createRegistry()
    reg.add(cap)
    for (const [args, path] of invalid) {
      const result = await reg.call(cap.id, args)
      expect(result).toMatchObject({ ok: false, refused: true })
      expect(result.error).toContain(path)
    }
    expect((await reg.call(cap.id, valid)).ok).toBe(true)
  }
  expect(runs).toBe(2)
})

test('JSON Schemas compile once, and unsupported schemas are refused instead of accepted', () => {
  let reads = 0
  const schema = {
    get type() {
      reads++
      return 'object'
    },
    properties: {},
  }
  const input = { json: schema }
  expect(() =>
    defineCapability({ id: 'demo.schema', summary: 'Checked input.', input, risk: 'read', run: (a) => a }),
  ).not.toThrow()
  expect(validate(input, {}).ok).toBe(true)
  expect(validate(input, {}).ok).toBe(true)
  expect(reads).toBe(1)
  const unsupported = { type: 'object', if: { type: 'object' }, then: { required: ['x'] } }
  expect(() =>
    defineCapability({
      id: 'demo.unsupported',
      summary: 'Bad input.',
      input: { json: unsupported },
      risk: 'read',
      run() {},
    }),
  ).toThrow(/unsupported JSON Schema/)
  expect(validate({ json: { type: 'not-a-type' } }, {}).error).toContain('unsupported JSON Schema')
  expect(validate({ json: [] }, {}).error).toContain('JSON Schema object')
})

test('a bad declaration is refused at definition, and warnings are for the lint', () => {
  expect(() => defineCapability({ id: 'Bad', summary: 'x', risk: 'read', run() {} })).toThrow('dotted lower case')
  expect(() => defineCapability({ id: 'a.b', summary: 'x'.repeat(161), risk: 'read', run() {} })).toThrow('under 160')
  expect(() => defineCapability({ id: 'a.b', summary: 'x', risk: 'nuke', run() {} })).toThrow('risk must be')
  expect(() => defineCapability({ id: 'a.b', summary: 'x', risk: 'write', run() {} })).toThrow('needs confirm')
  expect(() => defineCapability({ id: 'a.b', summary: 'x', input: { q: 'blob' }, risk: 'read', run() {} })).toThrow(
    'unknown kind',
  )
  const warns = lintDefinition({ id: 'a.b', summary: 'x', risk: 'destroy', confirm: 'Delete it', run() {} })
  expect(warns.map((w) => w.message)).toEqual([
    'has no plan: a dry run cannot say what it would do',
    'destroys and has no inverse: undo is not possible',
  ])
})

test('the decision: the user setting wins over the declared risk, and a marked capability always asks a person', () => {
  const r = createRegistry()
  const d = (cap, args, ctx) => r.decide(cap, args, ctx).do
  expect(d(echo(), { text: 'a' })).toBe('allow') // a read runs
  expect(d(write(), { title: 't' })).toBe('ask') // a write asks
  expect(d(write(), { title: 't' }, { override: 'allow' })).toBe('allow')
  expect(d(write(), { title: 't' }, { yolo: true })).toBe('allow')
  expect(d(echo(), { text: 'a' }, { override: 'ask' })).toBe('ask')
  expect(d(echo(), { text: 'a' }, { override: 'off' })).toBe('off')
  expect(d(write(), { title: 't' }, { unattended: true })).toBe('deny')
  const person = write({ alwaysAsk: true })
  expect(d(person, { title: 't' }, { override: 'allow', yolo: true })).toBe('ask')
  // confirm may say nothing for these arguments: then nothing needs a person
  expect(d(write({ confirm: () => '' }), { title: 't' })).toBe('allow')
})

test('a call is validated, decided, asked, run and recorded, and every listener hears the effect', async () => {
  const r = createRegistry({ now: () => 1000 })
  r.add(echo())
  r.add(write())
  const heard = []
  r.onEffect((e) => heard.push(e))
  r.onEffect(() => {
    throw new Error('a bad listener')
  }) // never stops a call

  const ok = await r.call('demo.echo', { text: 'ab', times: '2' }, { source: 'agent', reason: 'greet' })
  expect(ok).toMatchObject({ ok: true, value: 'abab' })
  expect(ok.effect).toMatchObject({ capability: 'demo.echo', source: 'agent', reason: 'greet', status: 'done' })

  expect(await r.call('demo.nope', {})).toMatchObject({ ok: false, refused: true })
  expect((await r.call('demo.ech', {})).error).toContain('did you mean demo.echo')
  expect((await r.call('demo.echo', { text: 1 })).error).toContain('takes text')

  // asking: no card wired is a refusal that says so; a no is a refusal; a yes runs, with the secret kept out of the record
  expect((await r.call('demo.save', { title: 't' })).error).toContain('needs approval and none was wired')
  expect((await r.call('demo.save', { title: 't' }, { ask: async () => false })).error).toContain('did not allow')
  const asked = []
  const yes = await r.call(
    'demo.save',
    { title: 'T', token: 'sekret' },
    {
      source: 'person',
      ask: async (q) => {
        asked.push(q)
        return true
      },
    },
  )
  expect(yes.ok).toBe(true)
  expect(asked[0]).toMatchObject({ text: 'Save "T"', plan: { would: 'save T' } })
  expect(yes.effect).toMatchObject({ approvedBy: 'person', args: { title: 'T', token: '[redacted]' } })
  expect(JSON.stringify(heard)).not.toContain('sekret')
  // a harness that already asked is not asked twice
  expect((await r.call('demo.save', { title: 'U' }, { preapproved: true })).effect.approvedBy).toBe('harness')
  // off and unattended are refusals with the reason
  expect((await r.call('demo.echo', { text: 'a' }, { override: 'off' })).error).toContain('turned off')
  expect((await r.call('demo.save', { title: 'U' }, { unattended: true })).error).toContain('nobody is watching')
  expect(heard.filter((e) => e.status === 'refused').length).toBeGreaterThanOrEqual(6)
  expect(r.effects(3)).toHaveLength(3)
})

test('a dry run says what would happen and changes nothing; a read still runs', async () => {
  const r = createRegistry()
  let ran = 0
  r.add(write({ run: () => ran++ }))
  r.add(write({ id: 'demo.bare', plan: undefined, run: () => ran++ }))
  r.add(echo())
  const dry = await r.call('demo.save', { title: 'T' }, { dry: true })
  expect(dry).toMatchObject({ ok: true, dry: true, value: { would: 'save T' } })
  expect((await r.call('demo.bare', { title: 'T' }, { dry: true })).value.skipped).toBe(true)
  expect((await r.call('demo.echo', { text: 'x' }, { dry: true })).value).toBe('x')
  expect(ran).toBe(0)
  expect(r.effects().filter((e) => e.status === 'dry')).toHaveLength(2)
})

test('failures are recorded, and a reversible call can be taken back through the same pipeline', async () => {
  const r = createRegistry()
  let value = 'a'
  r.add(
    write({
      id: 'demo.set',
      input: { to: 'string' },
      confirm: () => '',
      state: () => value,
      run: (a) => {
        value = a.to
        return { ok: true }
      },
      inverse: (e) => ({ id: 'demo.set', args: { to: e.previous } }),
    }),
  )
  r.add(echo({ id: 'demo.boom', run: () => Promise.reject(new Error('it broke')) }))
  const set = await r.call('demo.set', { to: 'b' }, { source: 'agent' })
  expect(set.effect).toMatchObject({ previous: 'a', value: 'b' })
  expect(value).toBe('b')
  expect((await r.undo(set.effect.id, { source: 'person' })).ok).toBe(true)
  expect(value).toBe('a')
  expect((await r.undo(set.effect.id)).error).toContain('cannot be undone')
  expect(await r.call('demo.boom', { text: 'x' })).toMatchObject({ ok: false, error: 'it broke' })
  expect(r.effects().at(-1)).toMatchObject({ status: 'failed', error: 'it broke' })
})

test('find, lint and the overlap report help a model find one tool and keep the set from blurring', () => {
  const r = createRegistry()
  r.add(echo())
  r.add(write())
  r.add(write({ id: 'demo.store', summary: 'Save a note.' }))
  expect(r.find('save note').map((c) => c.id)[0]).toMatch(/demo\.(save|store)/)
  expect(r.find('echo').map((c) => c.id)).toEqual(['demo.echo'])
  expect(overlapLint(r).length).toBe(1)
  expect(() => r.add(echo())).toThrow('already registered')
})

test('MCP both ways: a capability is an MCP tool with hints, and an MCP tool becomes a capability whose risk is its own hints', async () => {
  const mcp = toMcp(write({ risk: 'destroy' }))
  expect(mcp).toMatchObject({ name: 'demo.save', annotations: { readOnlyHint: false, destructiveHint: true } })
  const risk = (annotations) =>
    fromMcp({ server: 'Notes App', tool: { name: 'do-it', annotations }, call: async () => 'x' }).risk
  expect([
    risk({ readOnlyHint: true }),
    risk({ destructiveHint: true }),
    risk({ openWorldHint: true }),
    risk({}),
  ]).toEqual(['read', 'destroy', 'external', 'write'])
  const cap = fromMcp({
    server: 'Notes App',
    tool: {
      name: 'do-it',
      description: 'Does it.\nMore.',
      inputSchema: { type: 'object', properties: { a: { type: 'number' } }, required: ['a'] },
    },
    call: async (a) => ({ got: a }),
  })
  expect(cap).toMatchObject({ id: 'mcp.notes_app.do_it', summary: 'Does it.', untrusted: true })
  const r = createRegistry()
  r.add(cap)
  expect((await r.call(cap.id, {}, { ask: async () => true })).error).toContain('missing a') // its own schema is enforced
  const done = await r.call(cap.id, { a: 1 }, { ask: async () => true })
  expect(done.effect.untrusted).toBe(true)
  // a trusted server's tools do not ask
  const trusted = fromMcp({ server: 's', tool: { name: 't' }, call: async () => 1, trusted: true })
  expect((await r.call(r.add(trusted).id, {})).ok).toBe(true)
})

test("the bridge: a capability is the model's tool, every call goes through the pipeline, and the card sentence comes from the declaration", async () => {
  const reg = createRegistry()
  const cap = reg.add(write({ id: 'demo.bridged', confirm: (a) => `Bridge ${a.title}` }))
  const tool = toTool(cap, reg)
  expect(tool.name).toBe('demo_bridged')
  expect(tool.replay).toBe('unsafe')
  expect(toTool(reg.add(echo({ id: 'demo.reads' })), reg).replay).toBe('safe')
  expect(approvalOf('demo_bridged', { title: 'X' }, reg)).toBe('Bridge X')
  expect(approvalOf('demo_reads', { text: 'x' }, reg)).toBe('')
  expect(approvalOf('unknown_tool', {}, reg)).toBe('')
  const out = await tool.execute({ title: 'X' }, await approvedApi(tool.name))
  expect(JSON.parse(out.output[0].text)).toEqual({ saved: 'X' })
  const bad = await tool.execute({}, {})
  expect(bad.isError).toBe(true)
  expect(JSON.parse(bad.output[0].text).error).toContain('title is needed')
})

test('an existing tool is adopted and governed with its own schema and result untouched', async () => {
  const reg = createRegistry()
  const legacy = {
    name: 'legacy_thing',
    description: 'Does a legacy thing.\nLong text that the model reads.',
    parameters: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    replay: 'unsafe',
    execute: async ({ id }) => ({ output: [{ type: 'text', text: `did ${id}` }], isError: false }),
  }
  expect(adopt(legacy, { risk: 'write', confirm: (a) => `Do ${a.id}` })).toMatchObject({
    id: 'legacy.thing',
    risk: 'write',
    tool: 'legacy_thing',
  })
  const governed = govern(legacy, { risk: 'write', confirm: (a) => `Do ${a.id}` }, reg)
  expect(governed.name).toBe('legacy_thing')
  expect(await governed.execute({ id: '7' }, await approvedApi(governed.name))).toEqual({
    output: [{ type: 'text', text: 'did 7' }],
    isError: false,
  })
  expect(reg.effects().at(-1)).toMatchObject({ capability: 'legacy.thing', status: 'done', source: 'agent' })
  expect((await governed.execute({}, {})).isError).toBe(true) // its schema is still enforced
})
