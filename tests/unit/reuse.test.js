import { expect, test } from 'bun:test'
import { createPolicyHost, KINDS } from '../../src/client/runtime/browser-hub/policy-host.js'
import { reuseState } from '../../src/client/runtime/browser-hub/policy-state.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createTraces } from '../../src/client/runtime/browser-hub/traces.js'
import {
  ASK,
  createReuse,
  decodeReuse,
  kernel,
  REUSE,
  REUSE_PARAMS,
  REUSE_SLOTS,
  RUN,
} from '../../src/client/runtime/micro/reuse-infer.js'
import { REUSE_PACK } from '../../src/client/runtime/micro/reuse-pack.js'
import { alwaysRun, evaluateReuse, familiesOf, runReuse } from '../../src/client/runtime/micro/reuse-world.js'
import { rng } from '../../src/client/runtime/micro/rng.js'

test('the kernel: no weights can reuse a tool that changes things, a failed result, nothing earlier or known-different arguments', () => {
  const r = rng(3)
  const S = Object.fromEntries(REUSE_SLOTS.map((k, i) => [k, i]))
  for (let n = 0; n < 200; n++) {
    const w = Float64Array.from({ length: REUSE_PARAMS }, () => r.gauss() * 3)
    const net = createReuse(w, 0)
    for (const [slot, v] of [
      ['toolSafe', 0],
      ['earlierOk', 0],
      ['hasEarlier', 0],
      ['argsDiffer', 1],
    ]) {
      const f = REUSE_SLOTS.map(() => r.next())
      f[S[slot]] = v
      expect(kernel(f)).toBe(RUN)
      expect(net(f).answer).toBe(RUN)
    }
  }
})

test('the world is deterministic, never reuses in a family that changes things, and always-run costs the same as its own baseline', () => {
  const a = runReuse(7, alwaysRun, { families: ['sendMessage'] })
  expect(a).toEqual(runReuse(7, alwaysRun, { families: ['sendMessage'] }))
  expect(runReuse(7, () => REUSE, { families: ['sendMessage'] }).reuse).toBe(0)
  for (const fam of familiesOf('train', 2)) {
    const e = evaluateReuse(alwaysRun, 1, 20, [fam]).mean
    expect(e.cost).toBeCloseTo(e.base, 6)
    expect(e.stale + e.wrongRequest + e.saved).toBe(0)
  }
})

test('splits are whole families: nothing trained on is also tested on in a round', () => {
  for (const round of [1, 2]) {
    const t = familiesOf('train', round)
    for (const k of ['val', 'test']) for (const f of familiesOf(k, round)) expect(t).not.toContain(f)
    for (const f of familiesOf('test', round)) expect(familiesOf('val', round)).not.toContain(f)
  }
  for (const f of familiesOf('test', 2))
    expect([...familiesOf('train', 1), ...familiesOf('val', 1), ...familiesOf('test', 1)]).not.toContain(
      f === 'sendMessage' ? '' : f,
    )
})

test('the packed network runs, and the reuse kind is in the manifest with no rule in charge', () => {
  const net = createReuse(decodeReuse(REUSE_PACK), REUSE_PACK.margin, REUSE_PACK.mask)
  expect([REUSE, RUN, ASK]).toContain(net(REUSE_SLOTS.map(() => 0.5)).answer)
  expect(KINDS.reuse.slots).toEqual(REUSE_SLOTS)
  const files = createFileStore(memoryAdapter())
  const policy = createPolicyHost({ traces: createTraces({ files, getSettings: () => ({}) }), getSettings: () => ({}) })
  expect(() => policy.decide('reuse', {})).toThrow()
})

const gist = (name, args, result, ok = true) => ({ gist: `${name} ${args} -> ${ok ? 'ok' : 'failed'}: ${result}` })

test('reuseState reads the history: age, writes since, changed repeats, known arguments', () => {
  expect(reuseState([gist('models_list', '{"query":"free"}', 'a')], { name: 'fs_read' })).toBe(null)
  const h = [
    gist('models_list', '{"query":"free"}', 'a'),
    gist('models_list', '{"query":"free"}', 'b'),
    gist('fs_write', '{"path":"x"}', 'done'),
    gist('web_search', '{"q":"z"}', 'r'),
  ]
  const f = reuseState(h, { name: 'models_list', args: { query: 'free' } })
  expect(f.length).toBe(REUSE_SLOTS.length)
  expect(f[0]).toBe(1)
  expect(f[1]).toBeCloseTo(0.2, 5) // two calls after it
  expect(f[2]).toBeCloseTo(1 / 3, 2) // one write since (web_search is not looking-only by name here, so count what riskOf says)
  expect(f[3]).toBe(0.5) // one repeat that returned something different
  expect(f[5]).toBe(1) // models_list only looks
  expect(f[8]).toBe(1) // same arguments, known
  expect(reuseState(h, { name: 'models_list', args: { query: 'paid' } })[9]).toBe(1)
  expect(reuseState(h, { name: 'models_list' })[7]).toBe(0)
})

test('the host writes the shadow reuse numbers beside the cycle note, and checks the next call against the earlier result', async () => {
  const files = createFileStore(memoryAdapter())
  const traces = createTraces({ files, getSettings: () => ({}) })
  const policy = createPolicyHost({ traces, getSettings: () => ({}) })
  const history = [gist('models_list', '{"query":"free"}', 'a')]
  const run = {
    history,
    before: 0,
    last: { ok: true, text: 'x', outside: false },
    mode: 'ask first',
    recalled: false,
    depth: 0,
    st: { times: [] },
    budget: { limits: { calls: 80, steps: 40 } },
  }
  const d = { op: 'call', name: 'models_list', args: { query: 'free' } }
  expect(policy.cycle(run, 1, d, d)).toBe(d)
  history.push(gist('models_list', '{"query":"free"}', 'a')) // the call ran again: same result
  policy.cycle(run, 2, { op: 'answer' }, { op: 'answer' })
  const rows = await traces.rows('cycle')
  expect(rows[0].ru).toBeGreaterThanOrEqual(0)
  expect(rows[0].u0).toBe(1)
  expect(rows[0].vu).toBeGreaterThan(0)
  expect(rows[1].rv).toBe(1)
})

test('the consequence report counts the reuse shadow and checks it against what the next cycle saw', async () => {
  const { consequenceReport } = await import('../../src/client/runtime/micro/consequence-report.js')
  const base = { k: 'cycle', net: 0, netMargin: 1, s0: 0 }
  const rows = [
    { ...base, t: 1, step: 1, ru: 0 },
    { ...base, t: 2, step: 2, rv: 0 },
    { ...base, t: 3, step: 3, ru: 2 },
    { ...base, t: 4, step: 4, rv: 1 },
  ]
  const u = consequenceReport(rows).reuse
  expect(u.n).toBe(2)
  expect(u.reuse).toEqual({ n: 1, checked: 1, same: 0 })
  expect(u.reuseWouldBeWrong).toBe(1)
  expect(u.ask).toEqual({ n: 1, checked: 1, same: 1 })
})

test('active reuse is off by default and only on both switches; it returns the earlier full output, and never for a tool that changes things', async () => {
  const hist = [
    gist('models_list', '{"query":"free"}', 'a'),
    gist('models_list', '{"query":"free"}', 'a'),
    gist('models_list', '{"query":"free"}', 'a'),
  ]
  const messages = [
    {
      role: 'assistant',
      content: null,
      tool_calls: [{ id: 'c1', function: { name: 'models_list', arguments: '{"query":"free"}' } }],
    },
    { role: 'tool', tool_call_id: 'c1', content: 'the whole list' },
  ]
  const mk = (settings) => {
    const files = createFileStore(memoryAdapter())
    const traces = createTraces({ files, getSettings: () => settings })
    const policy = createPolicyHost({ traces, getSettings: () => settings })
    const run = {
      history: hist,
      messages,
      before: 0,
      last: { ok: true, text: 'x', outside: false },
      mode: 'ask first',
      recalled: false,
      depth: 0,
      st: { times: [] },
      budget: { limits: { calls: 80, steps: 40 } },
    }
    return { policy, run }
  }
  const d = { op: 'call', name: 'models_list', args: { query: 'free' } }
  for (const settings of [{}, { modelInCharge: true }, { modelCanReuse: true }]) {
    const { policy, run } = mk(settings)
    policy.cycle(run, 1, d, d)
    expect(await policy.reuse(run, d, 1, () => {})).toBe(null)
  }
  // both switches on: whatever the network says, the answer is either null or the earlier output, and a changing tool is always null
  const { policy, run } = mk({ modelInCharge: true, modelCanReuse: true })
  policy.cycle(run, 1, d, d)
  run.outputs = []
  const shown = []
  const got = await policy.reuse(run, d, 1, (...a) => shown.push(a))
  expect(got === true || got === null).toBe(true)
  if (got) {
    expect(messages.at(-1).content).toBe('the whole list')
    expect(shown.length).toBe(1)
  } else expect(messages.length).toBe(2)
  const w = { op: 'call', name: 'fs_write', args: { path: 'x' } }
  const other = mk({ modelInCharge: true, modelCanReuse: true })
  other.run.history = [...hist, gist('fs_write', '{"path":"x"}', 'ok')]
  other.policy.cycle(other.run, 1, w, w)
  expect(await other.policy.reuse(other.run, w, 1, () => {})).toBe(null)
})

test('an "ask" answer puts one yes/no question to the decision model and reuses only on a yes; no decider means the call is made', async () => {
  const mk = (judge) => {
    const settings = { modelInCharge: true, modelCanReuse: true }
    const files = createFileStore(memoryAdapter())
    const policy = createPolicyHost({
      traces: createTraces({ files, getSettings: () => settings }),
      getSettings: () => settings,
    })
    const messages = [
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'c1', function: { name: 'models_list', arguments: '{}' } }],
      },
      { role: 'tool', tool_call_id: 'c1', content: 'the whole list' },
    ]
    const run = {
      history: [gist('models_list', '{}', 'a')],
      messages,
      outputs: [],
      st: {},
      objective: 'x',
      decider: judge && { judge },
      reusePending: { answer: 2, name: 'models_list' },
    }
    return { policy, run, messages }
  }
  const d = { op: 'call', name: 'models_list', args: {} }
  const asked = []
  const yes = mk(async (q) => {
    asked.push(q)
    return { reuse: 0.9 }
  })
  expect(await yes.policy.reuse(yes.run, d, 1, () => {})).toBe(true)
  expect(asked.length).toBe(1)
  expect(yes.messages.at(-1).content).toBe('the whole list')
  const no = mk(async () => ({ reuse: 0.2 }))
  expect(await no.policy.reuse(no.run, d, 1, () => {})).toBe(null)
  const none = mk(null)
  expect(await none.policy.reuse(none.run, d, 1, () => {})).toBe(null)
  const broken = mk(async () => {
    throw new Error('down')
  })
  expect(await broken.policy.reuse(broken.run, d, 1, () => {})).toBe(null)
  const changed = mk(async () => ({ reuse: 1 }))
  changed.run.reusePending.answer = 1
  expect(await changed.policy.reuse(changed.run, d, 1, () => {})).toBe(null)
})
