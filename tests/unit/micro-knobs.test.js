import { expect, test } from 'bun:test'
import { fixedPolicy, knobWorld, netPolicy, rnnPolicy, TODAY, TYPES } from '../../src/client/runtime/micro/knobs.js'
import { knobStudy, tuneConstants } from '../../src/client/runtime/micro/knobs-study.js'
import { forwardRnn, paramCount, rnnOutputBias, rnnParams } from '../../src/client/runtime/micro/net.js'
import { evaluate, train } from '../../src/client/runtime/micro/train.js'

const world = knobWorld(16)

test('one network sets every number and stays under 400 weights', () => {
  expect(paramCount(world.shape)).toBeLessThan(400)
  expect(paramCount(world.shape)).toBeGreaterThan(300)
  expect(TYPES).toHaveLength(world.shape.outputs)
})

test('"today" is exactly the numbers the harness uses now', () => {
  expect(TODAY).toEqual({ steps: 12, wait: 1.2, timeout: 45, keep: 6, chars: 12000, agents: 3 })
  const p = fixedPolicy(TODAY)
  expect([p.wait([]), p.timeout([]), p.read([]), p.agents([])]).toEqual([1.2, 45, 12000, 3])
  expect(p.stop([0, 0, 11 / 30])).toBe(false)
  expect(p.stop([0, 0, 12 / 30])).toBe(true)
})

test('an episode replays exactly from its seed, and costs are all positive', () => {
  const p = fixedPolicy(TODAY)
  const a = world.run(5, p)
  expect(world.run(5, p)).toEqual(a)
  expect(world.run(6, p)).not.toEqual(a)
  for (const t of TYPES) expect(a[t === 'stop' ? 'stop' : t]).toBeGreaterThan(0)
  expect(a.score).toBeLessThan(0)
})

test('changing one number never reshuffles the random world another decision is judged on', () => {
  const base = world.run(9, fixedPolicy(TODAY))
  const other = world.run(9, fixedPolicy({ ...TODAY, steps: 30, timeout: 10 }))
  expect(other.keep).toBe(base.keep)
  expect(other.read).toBe(base.read)
  expect(other.agents).toBe(base.agents)
  expect(other.wait).toBe(base.wait)
})

test('a hard ceiling ends a run even when the network never says stop', () => {
  const never = { ...fixedPolicy(TODAY), stop: () => false }
  const r = world.run(3, never)
  expect(Number.isFinite(r.stop)).toBe(true)
  expect(r.stop).toBeLessThan(6 * (60 * 3 + 60) + 1)
})

test('a network policy keeps every number inside its safe range', () => {
  const w = new Float64Array(paramCount(world.shape)).map((_, i) => Math.sin(i) * 50) // wild weights
  const p = netPolicy(world.shape, w)
  const f = [0.3, 0.5, 0.7, 0.1, 0.9, 0, 0, 0]
  expect(p.wait(f)).toBeGreaterThanOrEqual(0.2)
  expect(p.wait(f)).toBeLessThanOrEqual(60)
  expect(p.timeout(f)).toBeGreaterThanOrEqual(3)
  expect(p.timeout(f)).toBeLessThanOrEqual(180)
  expect(p.read(f)).toBeGreaterThanOrEqual(500)
  expect(p.read(f)).toBeLessThanOrEqual(40000)
  expect(p.agents(f)).toBeGreaterThanOrEqual(1)
  expect(p.agents(f)).toBeLessThanOrEqual(8)
})

test('a fresh network starts where the harness is today, so a barely trained one behaves like it', () => {
  const mean = new Float64Array(paramCount(world.shape))
  world.init(mean)
  const p = netPolicy(world.shape, mean) // all hidden weights zero: only the output biases speak
  const f = Array(8).fill(0)
  expect(p.wait(f)).toBeCloseTo(TODAY.wait, 1)
  expect(p.timeout(f)).toBeCloseTo(TODAY.timeout, 0)
  expect(p.read(f)).toBeCloseTo(TODAY.chars, -2)
  expect(Math.round(p.agents(f))).toBe(TODAY.agents)
})

test('tuned constants are never worse than today on the world they were tuned on', () => {
  const tuned = tuneConstants(world, 77, 60)
  const cost = (k) => -evaluate(world, fixedPolicy(k), 77, 60).score
  expect(cost(tuned)).toBeLessThanOrEqual(cost(TODAY))
})

test('training moves the network off its start and the result is reproducible', () => {
  const o = { world, seed: 4, generations: 3, pop: 8, episodes: 3 }
  const a = train(o).weights
  expect(Array.from(train(o).weights)).toEqual(Array.from(a))
  const start = new Float64Array(paramCount(world.shape))
  expect(Array.from(a)).not.toEqual(Array.from(start))
})

test('a knob study reports every world, the tuned constants and the picked network', () => {
  const r = knobStudy({
    runs: 1,
    seed: 2,
    generations: 3,
    pop: 8,
    episodes: 3,
    testEpisodes: 8,
    valEpisodes: 6,
    tuneEpisodes: 8,
  })
  expect(r.parameters).toBeLessThan(400)
  expect(r.worlds).toHaveLength(5)
  expect(r.weights).toHaveLength(r.parameters)
  for (const w of r.worlds)
    for (const k of ['today', 'tuned', 'retuned', 'learned']) expect(Number.isFinite(w[k].score)).toBe(true)
})

test('a recurrent network carries a state from one call to the next, and reset forgets it', () => {
  const shape = { inputs: 3, hidden: 4, outputs: 2 }
  const w = new Float64Array(rnnParams(shape)).map((_, i) => Math.sin(i * 1.7) * 0.8)
  const h = new Float64Array(4)
  const first = Array.from(forwardRnn(shape, w, [1, 0, 0], h))
  const second = Array.from(forwardRnn(shape, w, [1, 0, 0], h)) // the same input, a different state
  expect(second).not.toEqual(first)
  h.fill(0)
  expect(Array.from(forwardRnn(shape, w, [1, 0, 0], h))).toEqual(first)
  const bias = new Float64Array(rnnParams(shape))
  bias[rnnOutputBias(shape, 1)] = 4
  expect(Array.from(forwardRnn(shape, bias, [0, 0, 0], new Float64Array(4)))).toEqual([0, 4])
  expect(rnnOutputBias(shape, 1)).toBe(rnnParams(shape) - 1)
})

test('a recurrent policy keeps every number inside its safe range, and a new episode starts with a clean state', () => {
  const rw = knobWorld(11, { recurrent: true, memory: 'last' })
  expect(rw.params).toBeLessThan(400)
  const w = new Float64Array(rw.params).map((_, i) => Math.sin(i) * 40)
  const p = rnnPolicy(rw.shape, w)
  const f = [0.3, 0.5, 0.7, 0.1, 0.9, 0, 0, 0]
  for (let i = 0; i < 20; i++) {
    expect(p.timeout(f)).toBeGreaterThanOrEqual(3)
    expect(p.timeout(f)).toBeLessThanOrEqual(180)
    expect(p.agents(f)).toBeLessThanOrEqual(8)
  }
  const a = rw.run(7, p)
  expect(rw.run(7, p)).toEqual(a) // the episode resets the state itself, so playing it twice is the same
})

test('raw-observation mode withholds the running averages and the world hint, and is still reproducible', () => {
  const seen = []
  const spy = {
    ...fixedPolicy(TODAY),
    wait: (f) => {
      seen.push(f[3])
      return TODAY.wait
    },
  }
  const stats = knobWorld(16)
  const last = knobWorld(16, { memory: 'last' })
  stats.run(4, spy)
  expect(seen.some((x) => x > 0)).toBe(true) // the hint about how flaky the tools are
  seen.length = 0
  last.run(4, spy)
  expect(seen.every((x) => x === 0)).toBe(true)
  expect(last.run(4, fixedPolicy(TODAY))).toEqual(last.run(4, fixedPolicy(TODAY)))
})
