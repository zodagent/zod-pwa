import { expect, test } from 'bun:test'
import { OUTCOME, playSession, sessionOf, specOf, TOOLS } from '../../src/client/runtime/micro/real/harness-session.js'
import { SESSION_ACTIONS } from '../../src/client/runtime/micro/real/session-policy.js'

const A = Object.fromEntries(SESSION_ACTIONS.map((a, i) => [a, i]))
const levers = (_f, ctx) =>
  ctx.phase === 'pre' ? (ctx.next ? A.replay : A.continue) : ctx.d?.op === 'answer' ? A.render : A.continue

test('a kind of task is a pure function of its seed, built from known tools, and the prompt names each step and its argument', () => {
  expect(specOf(7)).toEqual(specOf(7))
  for (let s = 0; s < 30; s++) {
    const sp = specOf(s)
    for (const step of sp.plan) {
      expect(Object.keys(TOOLS)).toContain(step.tool)
      expect(sp.prompt).toContain(step.tool)
      if (TOOLS[step.tool]) expect(sp.prompt).toContain(step.arg)
    }
  }
})

test('a session draws its tasks from a small pool, so work repeats', () => {
  let repeats = 0
  for (let s = 0; s < 20; s++) {
    const kinds = sessionOf(s).map((t) => t.kind)
    repeats += kinds.length - new Set(kinds).size
    for (const t of sessionOf(s)) expect(t.spec).toEqual(sessionOf(s)[kinds.indexOf(t.kind)].spec)
  }
  expect(repeats).toBeGreaterThan(20 * 2) // on average more than two repeats in eight tasks
})

test('a session on the real loop ends with scored tasks, counts every request by class, and spends no credit', async () => {
  const had = globalThis.fetch
  let leaked = 0
  globalThis.fetch = () => {
    leaked++
    throw new Error('the game must not use the network')
  }
  try {
    const r = await playSession(3, null)
    expect(r.tasks).toHaveLength(8)
    expect(r.requests.s1).toBeGreaterThan(0)
    expect(r.requests.s2).toBeGreaterThan(0)
    expect(r.cost).toBeGreaterThan(0)
    expect(r.outcome).toBe(r.tasks.reduce((s, t) => s + OUTCOME[t.outcome], 0))
    expect(r.replays + r.renders).toBe(0) // System 3 is left out: the rules alone replay and render nothing
  } finally {
    globalThis.fetch = had
  }
  expect(leaked).toBe(0)
})

test('the same session played twice gives the same result', async () => {
  const a = await playSession(5, null)
  const b = await playSession(5, null)
  expect(a.score).toBe(b.score)
  expect(a.requests).toEqual(b.requests)
})

test('the request-removing levers are live: replays and renders happen with a controller that asks for them, never without, and the seams are put back', async () => {
  let replays = 0
  let fewer = 0
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const plain = await playSession(seed, null)
    const used = await playSession(seed, levers)
    replays += used.replays
    fewer += +(used.requests.s1 < plain.requests.s1)
  }
  expect(replays).toBeGreaterThan(0)
  expect(fewer).toBeGreaterThan(0) // a replayed step needs no decision-model request
  expect(globalThis.__zodStepRunner).toBeUndefined()
  expect(globalThis.__zodWaitMs).toBeUndefined()
})
