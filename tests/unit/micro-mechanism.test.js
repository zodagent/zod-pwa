import { expect, test } from 'bun:test'
import {
  MECH_ACTIONS,
  MECH_FEATURES,
  mechanismPolicy,
  mechanismWorld,
  rulePolicy,
  runMechanism,
  todayPolicy,
} from '../../src/client/runtime/micro/mechanism.js'
import { paramCount } from '../../src/client/runtime/micro/net.js'
import { rng } from '../../src/client/runtime/micro/rng.js'

test('an hour of the mechanism replays exactly from its seed', async () => {
  const a = await runMechanism(5, todayPolicy)
  expect(await runMechanism(5, todayPolicy)).toEqual(a)
  expect((await runMechanism(6, todayPolicy)).cost).not.toBe(a.cost)
})

test('the mechanism keeps its own guarantee whatever the policy does: nothing lost, nothing sent to another chat', async () => {
  const r = rng(77)
  for (let seed = 1; seed <= 12; seed++) {
    const hostile = () => r.int(MECH_ACTIONS.length) // a policy that does anything at all, at random
    const res = await runMechanism(seed, hostile)
    expect(res.mechanismIntact).toBe(1)
  }
  for (const p of [() => 0, todayPolicy, rulePolicy, () => 3, () => 4, () => 7]) {
    expect((await runMechanism(3, p)).mechanismIntact).toBe(1)
  }
})

test('the world is run on the real queue and bell: dropping, dismissing and muting do what the real code does', async () => {
  const drop = await runMechanism(3, (f) => (f[0] > 0 ? 3 : f[1] > 0 ? 4 : 0))
  expect(drop.dropped).toBeGreaterThan(0)
  const dismiss = await runMechanism(3, () => 5)
  expect(dismiss.dismissStale + dismiss.dismissFresh).toBeGreaterThan(0)
  const mute = await runMechanism(3, () => 10)
  expect(mute.mutes).toBe(1) // muting twice in a row is one change
  expect(mute.interruptions).toBe(0) // a muted bell raises nothing
  const loud = await runMechanism(3, () => 0)
  expect(loud.interruptions).toBeGreaterThan(0)
})

test('losing a message is never free, and neither is cutting a healthy run short or acting for nothing', async () => {
  const dropAll = await runMechanism(2, (f) => (f[0] > 0 ? 3 : f[1] > 0 ? 4 : 0))
  const noop = await runMechanism(2, () => 0)
  expect(dropAll.dropOther + dropAll.dropUrgent).toBeGreaterThan(0)
  expect(dropAll.cost).toBeGreaterThan(noop.cost - 40)
  const spam = await runMechanism(2, () => 6)
  expect(spam.k_actions).toBeGreaterThan(5) // acting costs even when there is nothing to do
})

test('draining a waiting message and stopping a hung run are worth something, so the rules beat doing nothing', async () => {
  let rules = 0
  let nothing = 0
  for (let s = 1; s <= 8; s++) {
    rules += (await runMechanism(s, rulePolicy)).cost
    nothing += (await runMechanism(s, () => 0)).cost
  }
  expect(rules).toBeLessThan(nothing)
})

test('the network sized for it covers every operation, and banning an operation really removes it', async () => {
  const shape = mechanismWorld.shape
  expect(shape.inputs).toBe(MECH_FEATURES.length)
  expect(shape.outputs).toBe(MECH_ACTIONS.length)
  expect(paramCount(shape)).toBeLessThan(450)
  const w = new Float64Array(paramCount(shape))
  w[paramCount(shape) - 1] = 9 // the last output's bias: "unmute" wins everywhere
  const f = Array(shape.inputs).fill(0)
  expect(mechanismPolicy(shape, w)(f)).toBe(11)
  expect(mechanismPolicy(shape, w, [11])(f)).not.toBe(11)
})
