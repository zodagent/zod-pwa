import { expect, test } from 'bun:test'
import {
  authorize,
  calibrationError,
  check,
  choice,
  confidenceOf,
  conforms,
  fitCalibration,
  load,
  manifestOf,
  ranking,
  selection,
} from '../../src/client/runtime/micro/decision.js'
import { createNervousSystem, messageFor } from '../../src/client/runtime/micro/nervous.js'
import { forward, outputBias, paramCount } from '../../src/client/runtime/micro/net.js'
import { REFLEXES } from '../../src/client/runtime/micro/reflexes.js'
import { rng, subSeed } from '../../src/client/runtime/micro/rng.js'
import { makeSession, SCHEMAS, TICKS } from '../../src/client/runtime/micro/session.js'
import { study } from '../../src/client/runtime/micro/study.js'
import {
  alwaysAsk,
  evaluate,
  policyFrom,
  ruleGate,
  testSeed,
  train,
  trainSeed,
  WORLDS,
} from '../../src/client/runtime/micro/train.js'
import { ACTIONS, runEpisode } from '../../src/client/runtime/micro/world.js'

test('the same seed gives the same numbers, and a different seed does not', () => {
  const a = rng(5)
  const b = rng(5)
  for (let i = 0; i < 20; i++) expect(a.next()).toBe(b.next())
  expect(rng(5).next()).not.toBe(rng(6).next())
  const g = rng(9)
  const xs = Array.from({ length: 4000 }, () => g.gauss())
  const mean = xs.reduce((s, x) => s + x, 0) / xs.length
  expect(Math.abs(mean)).toBeLessThan(0.1)
  expect(rng(3).expo(10)).toBeGreaterThan(0)
})

test('training seeds are even, test seeds are odd, so a test episode was never trained on', () => {
  for (let i = 0; i < 200; i++) {
    expect(trainSeed(7, i) % 2).toBe(0)
    expect(testSeed(7, i) % 2).toBe(1)
  }
  expect(new Set(Array.from({ length: 50 }, (_, i) => subSeed(1, i))).size).toBe(50)
})

test('an episode replays exactly from its seed', () => {
  const run = (s) => runEpisode(s, ruleGate)
  expect(run(42)).toEqual(run(42))
  expect(run(42)).not.toEqual(run(43))
})

test('"finish" without proof is never taken on a policy\'s word: it becomes a question to the decision model', () => {
  const finish = () => ACTIONS.indexOf('finish')
  const r = runEpisode(11, finish)
  expect(r.vetoes).toBeGreaterThan(0)
  expect(r.decisionCalls).toBeGreaterThan(0)
})

test('asking the decision model every step costs a call every step, and a rule gate asks far less', () => {
  const ask = evaluate(WORLDS.decision, alwaysAsk, 3, 200)
  const rule = evaluate(WORLDS.decision, ruleGate, 3, 200)
  expect(ask.deferred).toBeCloseTo(ask.steps, 5)
  expect(rule.decisionCalls).toBeLessThan(ask.decisionCalls * 0.5)
})

test('an outputs bias is found where the network keeps it', () => {
  const s = { inputs: 2, hidden: 3, outputs: 2 }
  const w = new Float64Array(paramCount(s))
  w[outputBias(s, 1)] = 5
  expect(Array.from(forward(s, w, [0, 0]))).toEqual([0, 5])
  expect(outputBias(s, 1)).toBe(paramCount(s) - 1) // the last output's bias is the last weight
})

test('a package is a manifest: capability, input schema, vocabulary, null and abstain candidates, and it refuses what does not fit', () => {
  const w = WORLDS.decision
  const weights = new Float64Array(paramCount(w.shape)).map((_, i) => Math.fround(Math.sin(i)))
  const m = JSON.parse(JSON.stringify(manifestOf(w, weights)))
  expect(m.protocol).toBe('jev.decision.v1')
  expect([m.capability, m.input_schema, m.vocab]).toEqual(['gate', 'gate.v1', 'gate.actions.v1'])
  expect([m.null_candidate, m.abstain_candidate]).toEqual(['continue', 'defer'])
  expect(m.model.parameters).toBeLessThan(300)
  expect(check(m)).toEqual([])
  expect(check({ ...m, model: { ...m.model, weights: [1, 2] } })).toContain('weights do not fit the shape')
  expect(check({ ...m, null_candidate: 'nope' })).toContain('null candidate is not in the vocabulary')
  expect(check({ ...m, protocol: 'other' })).toHaveLength(1)
  expect(() => load({ ...m, candidates: ['a'] })).toThrow()
  expect(conforms(m)).toBeNull()
})

test('an envelope carries scores, a raw margin and a separate calibrated confidence; null and abstain are different answers', () => {
  const w = WORLDS.decision
  const weights = new Float64Array(paramCount(w.shape))
  const pick = (name) => {
    const x = new Float64Array(weights)
    x[outputBias(w.shape, w.actions.indexOf(name))] = 3
    return load(manifestOf(w, x)).decide(Array(w.shape.inputs).fill(0))
  }
  const nul = pick('continue')
  expect(nul.isNull).toBe(true)
  expect(nul.abstain).toBe(false)
  expect(nul.confidence).toBeNull() // never calibrated: no pretending the margin is a probability
  expect(nul.margin).toBeGreaterThan(0)
  const ask = pick('defer')
  expect(ask.abstain).toBe(true)
  expect(ask.isNull).toBe(false)
  expect(choice(ask)).toBeNull()
  expect(choice(nul)).toBe('continue')
})

test('calibration turns a margin into the chance of being right, and it is judged on error, not trusted', () => {
  const r = rng(4)
  // a model that is right more often when its margin is large
  const pairs = Array.from({ length: 3000 }, () => {
    const m = r.next() * 2
    return [m, r.next() < 0.5 + 0.45 * Math.min(1, m)]
  })
  const cal = fitCalibration(pairs)
  expect(cal.y.every((y, i) => i === 0 || y >= cal.y[i - 1])).toBe(true) // never falls as the margin grows
  expect(confidenceOf(cal, 1.9)).toBeGreaterThan(confidenceOf(cal, 0.05))
  const held = Array.from({ length: 3000 }, () => {
    const m = r.next() * 2
    return [m, r.next() < 0.5 + 0.45 * Math.min(1, m)]
  })
  expect(calibrationError(held.map(([m, ok]) => [confidenceOf(cal, m), ok]))).toBeLessThan(0.05)
  expect(calibrationError(held.map(([m, ok]) => [m / (1 + m), ok]))).toBeGreaterThan(0.1) // a squashed margin is not a probability
  expect(fitCalibration(pairs.slice(0, 10))).toBeNull()
})

test('a low confidence abstains even when the best candidate is not "defer"; the harness decides whether to carry a recommendation out', () => {
  const w = WORLDS.decision
  const weights = new Float64Array(paramCount(w.shape))
  weights[outputBias(w.shape, w.actions.indexOf('stop'))] = 1
  const m = manifestOf(w, weights, { calibration: { type: 'isotonic', x: [0, 10], y: [0.2, 0.2] }, abstain_below: 0.5 })
  const e = load(m).decide(Array(w.shape.inputs).fill(0))
  expect(e.confidence).toBe(0.2)
  expect(e.abstain).toBe(true)
  expect(authorize(e).delegate).toBe(true)
  const sure = load({ ...m, abstain_below: 0.1 }).decide(Array(w.shape.inputs).fill(0))
  expect(authorize(sure, { allowed: new Set(['continue']) })).toMatchObject({
    approved: false,
    reason: 'not allowed here',
  })
  expect(
    authorize(sure, { vetoes: [(a) => (a === 'stop' ? 'the person has not agreed to stop' : null)] }).approved,
  ).toBe(false)
  expect(authorize(sure, { allowed: new Set(['stop']) })).toMatchObject({ approved: true, action: 'stop' })
})

test('one envelope reads as a choice, a ranking or a selection', () => {
  const e = { candidates: ['a', 'b', 'c'], scores: [0.1, 0.9, 0.5], abstain: false, best: 1 }
  expect(choice(e)).toBe('b')
  expect(ranking(e).map((r) => r.candidate)).toEqual(['b', 'c', 'a'])
  expect(selection(e, { k: 2 })).toEqual(['b', 'c'])
  expect(selection(e, { min: 0.6 })).toEqual(['b'])
})

test('training the same seed twice gives the same weights; another seed gives other weights', () => {
  const o = { world: WORLDS.decision, generations: 4, pop: 8, episodes: 4 }
  const a = train({ ...o, seed: 2 }).weights
  expect(Array.from(train({ ...o, seed: 2 }).weights)).toEqual(Array.from(a))
  expect(Array.from(train({ ...o, seed: 3 }).weights)).not.toEqual(Array.from(a))
})

test('a trained policy asks the decision model less than today does, and does not do worse than an untrained one', () => {
  const w = WORLDS.decision
  const { weights } = train({ world: w, seed: 4, generations: 60, pop: 48, episodes: 16 })
  const raw = train({ world: w, seed: 4, generations: 0 }).weights
  const t = evaluate(w, policyFrom(w, weights), 21, 300)
  const ask = evaluate(w, alwaysAsk, 21, 300)
  expect(t.decisionCalls).toBeLessThan(ask.decisionCalls)
  expect(t.score).toBeGreaterThan(evaluate(w, policyFrom(w, raw), 21, 300).score - 1)
})

test('a study reports the picked policy, the baselines, the spread and the changed worlds', () => {
  const r = study({
    world: 'decision',
    runs: 2,
    seed: 8,
    testEpisodes: 60,
    valEpisodes: 40,
    overrides: { generations: 6, pop: 16, episodes: 6 },
  })
  expect(r.trained).toHaveLength(2)
  expect(r.picked).toBeGreaterThanOrEqual(0)
  expect(r.saved['ask every step']).toBe(0)
  expect(r.shifts.length).toBeGreaterThan(3)
  expect(r.package.protocol).toBe('jev.decision.v1')
  expect(conforms(r.package)).toBeNull()
  expect(r.verdict).toHaveProperty('ship')
  expect(r.footprint.parameters).toBeLessThan(300)
  expect(r.calibration.sweep.length).toBeGreaterThan(0)
  expect(Number.isFinite(r.micro.cost)).toBe(true)
  expect(() => study({ world: 'nope' })).toThrow()
})

test('the heartbeat world: a 1-second beat beats an always-asleep harness on late trouble, and costs far more beats', () => {
  const w = WORLDS.pulse
  const fast = evaluate(w, () => 3, 5, 10)
  const asleep = evaluate(w, () => 0, 5, 10)
  expect(fast.lateSeconds).toBeLessThan(asleep.lateSeconds)
  expect(fast.beats).toBeGreaterThan(asleep.beats * 50)
})

// ---- the offline nervous system -----------------------------------------------------------------------------------------------------------------

/** A package that always answers `answer`: its output bias is raised and every other weight is zero. */
const always = (name, answer) => {
  const w = WORLDS[name]
  const weights = new Float64Array(paramCount(w.shape))
  weights[outputBias(w.shape, w.actions.indexOf(answer))] = 3
  return manifestOf(w, weights)
}
const calm = {
  inputs: 0,
  sinceInput: 40,
  visible: false,
  pendingOps: 0,
  icm: 0,
  due: 90,
  pendingRoutines: 0,
  activeRun: 0,
  battery: 0.9,
  cpu: 0.1,
  frame: 0.3,
  queue: 0,
  unfinished: 0,
  providers: 0,
  recentChange: false,
  sinceOpen: 99,
}

test('an offline hour replays exactly from its seed, and every reflex schema fits its readings', () => {
  const a = makeSession(7)
  expect(a).toHaveLength(TICKS)
  expect(JSON.stringify(makeSession(7)[100])).toBe(JSON.stringify(a[100]))
  expect(JSON.stringify(makeSession(8)[100])).not.toBe(JSON.stringify(a[100]))
  for (const [name, s] of Object.entries(SCHEMAS)) {
    expect(s.from(a[50].raw)).toHaveLength(s.inputs.length)
    expect(WORLDS[name].features).toEqual(s.inputs)
  }
})

test('each of the six reflexes is a world with a vocabulary, a null answer and a rule that beats doing nothing', () => {
  expect(REFLEXES).toEqual(['activity', 'progress', 'initiative', 'memory', 'interaction', 'resource'])
  for (const name of REFLEXES) {
    const w = WORLDS[name]
    expect(w.actions).toContain(w.nullAction)
    expect(w.shape.outputs).toBe(w.actions.length)
    expect(paramCount(w.shape)).toBeLessThan(100)
    const rule = evaluate(w, w.rules.rule, 5, 30)
    const nothing = evaluate(w, w.rules[`always ${w.nullAction}`], 5, 30)
    expect(rule.score).toBeGreaterThan(nothing.score)
    expect(rule.points).toBeGreaterThan(0)
  }
})

test('noisier sensors make the rule worse, and the same seed scores the same', () => {
  const w = WORLDS.activity
  const clean = evaluate(w, w.rules.rule, 5, 40, { noise: 0.02 })
  const noisy = evaluate(w, w.rules.rule, 5, 40, { noise: 0.5 })
  expect(noisy.accuracy).toBeLessThan(clean.accuracy)
  expect(evaluate(w, w.rules.rule, 5, 10)).toEqual(evaluate(w, w.rules.rule, 5, 10))
})

test('a short reflex study returns a conforming package and a verdict', () => {
  const r = study({
    world: 'memory',
    runs: 2,
    seed: 3,
    testEpisodes: 30,
    valEpisodes: 20,
    overrides: { generations: 8, pop: 16, episodes: 4 },
  })
  expect(conforms(r.package)).toBeNull()
  expect(r.package.capability).toBe('memory')
  expect(r.verdict).toHaveProperty('ship')
  expect(r.shifts.map((s) => s.label)).toContain('noisier sensors (0.30)')
})

test('after a quiet stretch the nervous system drops its timer, and an event wakes it', () => {
  const ns = createNervousSystem({ packages: { activity: always('activity', 'idle') } })
  let r
  for (let i = 0; i < 5; i++) {
    r = ns.tick(calm)
    expect(r.nextBeatMs).toBe(30000)
  }
  r = ns.tick(calm)
  expect(r.asleep).toBe(true)
  expect(r.nextBeatMs).toBeNull() // no timer at all
  ns.wake()
  expect(ns.tick(calm).asleep).toBe(false)
})

test('a working person keeps it awake and on a short beat', () => {
  const ns = createNervousSystem({ packages: { activity: always('activity', 'active') } })
  for (let i = 0; i < 10; i++) expect(ns.tick({ ...calm, inputs: 5, sinceInput: 0 }).nextBeatMs).toBe(2000)
  expect(ns.status().arousal).toBe('working')
})

test('a missing, mismatched or broken package is left out, and the rest still work', () => {
  const bad = { ...always('memory', 'keep'), input_schema: 'something.else' }
  const ns = createNervousSystem({
    packages: { activity: always('activity', 'idle'), memory: bad, resource: { protocol: 'nope' } },
  })
  expect(ns.loaded()).toEqual(['activity'])
  expect(Object.keys(ns.skipped).sort()).toEqual(['memory', 'resource'])
  expect(ns.tick(calm).decisions).toHaveLength(1)
})

test('the harness can refuse a reflex, and the status message only says what is true', () => {
  const ns = createNervousSystem({
    packages: { interaction: always('interaction', 'show_pending') },
    allowed: { interaction: new Set(['stay_silent']) },
  })
  const r = ns.tick({ ...calm, pendingRoutines: 3 }, { opened: true })
  expect(r.decisions[0]).toMatchObject({ head: 'interaction', choice: 'show_pending', approved: false })
  expect(messageFor('show_pending', { pendingRoutines: 3 })).toBe('3 routines pending.')
  expect(messageFor('show_pending', { pendingRoutines: 0 })).toBeNull() // nothing pending: nothing is claimed
  expect(messageFor('suggest_resume', { unfinished: 1 })).toContain('1 unfinished item')
  expect(messageFor('status_summary', { pendingRoutines: 0, providers: 0 })).toBe(
    'no routines pending, no model connected.',
  )
  expect(messageFor('stay_silent', {})).toBeNull()
  expect(messageFor('suggest_resume', { unfinished: 0, pendingRoutines: 2 })).toBe('2 routines pending.') // nothing unfinished: the next true thing
  expect(messageFor('suggest_resume', { unfinished: 0, pendingRoutines: 0 })).toBeNull()
  expect(messageFor('acknowledge', { recentChange: false })).toBeNull() // nothing changed: nothing is acknowledged
  expect(messageFor('acknowledge', { recentChange: true })).toBe('Noted.')
})

test('only the reflexes that are relevant run on a tick', () => {
  const ns = createNervousSystem({
    packages: {
      activity: always('activity', 'idle'),
      progress: always('progress', 'changing'),
      memory: always('memory', 'keep'),
    },
  })
  expect(ns.tick(calm).decisions.map((d) => d.head)).toEqual(['activity'])
  expect(ns.tick(calm, { op: true, obs: true }).decisions.map((d) => d.head)).toEqual([
    'activity',
    'progress',
    'memory',
  ])
})
