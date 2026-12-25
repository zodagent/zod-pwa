// The magic numbers of the harness as decisions. Today a step cap, a retry wait, a request timeout, how much context to keep, how much of a result to read and
// how many background agents to allow are all fixed numbers. Here one tiny network sets each of them from what it can see (progress, recent latencies, load),
// in a simulated harness where every cost is in the same unit (seconds-equivalent). A hard ceiling stays in code: the network picks inside a safe range.
import { forward, forwardRnn, outputBias, rnnOutputBias, rnnParams } from './net.js'
import { rng, subSeed } from './rng.js'

export const TYPES = ['stop', 'wait', 'timeout', 'keep', 'read', 'agents']
const SLOTS = 8
/** @type {Record<string, [number, number]>} */
const RANGE = { wait: [0.2, 60], timeout: [3, 180], read: [500, 40000] }
const STEP_CEILING = 60 // the one hard ceiling: no run goes past it, whatever the network says

/** What the harness uses today, as found in the code: chat.js MAX_STEPS, index.js retryMs, requester.js FIRST_BYTE_MS, compress.js KEEP, chat.js RESULT_KEEP, agents.js MAX_RUNNING. */
export const TODAY = { steps: 12, wait: 1.2, timeout: 45, keep: 6, chars: 12000, agents: 3 }

const clip = (x, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x))
const lg = (x, k) => clip(Math.log(1 + Math.max(0, x)) / k)
// Clamped after the maths: rounding must never let a number past the edge of its safe range.
const logmap = (y, [lo, hi]) =>
  clip(Math.exp(Math.log(lo) + ((Math.log(hi) - Math.log(lo)) * (clip(y, -1, 1) + 1)) / 2), lo, hi)
const unlog = (v, [lo, hi]) => (2 * (Math.log(v) - Math.log(lo))) / (Math.log(hi) - Math.log(lo)) - 1

/** The hidden state of one episode: how fast the provider is, how long trouble takes to heal, how hard the tasks are, how busy the machine is. */
function worldOf(r, over) {
  const speed = r.next()
  return {
    latency: (speed < 0.3 ? 5 : speed < 0.8 ? 14 : 40) * (over.latency ?? 1),
    heal: [1.5, 5, 20][r.int(3)] * (over.heal ?? 1),
    q: 0.35 + 0.5 * r.next(),
    hard: over.hard ?? 1,
    cpu: clip(0.2 + 0.5 * r.next() + (over.cpu ?? 0)),
  }
}
const lognormal = (r, median) => Math.exp(Math.log(median) + 0.6 * r.gauss())

/** Stop or carry on, each step. Some tasks cannot be finished at all; a hard ceiling ends everything. */
function runStop(r, w, pol) {
  const need = Math.max(2, Math.round((3 + r.int(8)) * w.hard))
  const hopeless = r.chance(0.15)
  const est = need * (1 + 0.3 * r.gauss())
  let got = 0
  let steps = 0
  let since = 0
  while (got < need && steps < STEP_CEILING) {
    const f = [clip(got / Math.max(1, est)), got / (steps + 1), steps / 30, since / 10, est / 12 / w.hard, 0, 0, 0]
    if (pol.stop(f)) break
    steps++
    if (!hopeless && r.chance(w.q)) {
      got++
      since = 0
    } else since++
  }
  return steps * 3 + (got >= need ? 0 : 60)
}

/** A failure heals after a hidden time; the network picks how long to wait before each look. */
function runWait(r, w, pol, seen, raw) {
  const heals = lognormal(r, w.heal)
  let elapsed = 0
  let cost = 0
  for (let tries = 0; tries < 4; tries++) {
    const f = [tries / 4, lg(elapsed, 5), lg(seen.heal, 5), raw ? 0 : w.heal >= 20 ? 0.8 : 0.2, 0, 0, 0, 0]
    elapsed += pol.wait(f)
    if (elapsed >= heals) {
      seen.heal = raw || !seen.heal ? heals : 0.7 * seen.heal + 0.3 * heals
      return elapsed + cost
    }
    cost += 2
  }
  seen.heal = raw || !seen.heal ? heals : 0.7 * seen.heal + 0.3 * heals
  return elapsed + cost + 40
}

/** A request answers after a hidden delay, or never: the network picks how long to wait for it. */
function runTimeout(r, w, pol, seen, raw) {
  const delay = r.chance(0.05) ? Number.POSITIVE_INFINITY : lognormal(r, w.latency)
  let cost = 0
  for (let a = 0; a < 3; a++) {
    const f = [a / 3, lg(seen.lat, 6), lg(seen.max, 6), seen.fail, lg(seen.last, 6), 0, 0, 0]
    const t = pol.timeout(f)
    seen.last = t
    if (delay <= t) {
      seen.lat = raw || !seen.lat ? delay : 0.7 * seen.lat + 0.3 * delay
      seen.max = raw ? delay : Math.max(seen.max * 0.9, delay)
      seen.fail = raw ? 0 : seen.fail * 0.8
      return cost + delay
    }
    seen.fail = raw ? 1 : Math.min(1, seen.fail + 0.2)
    cost += t + 8
  }
  return cost + 40
}

/** Which of twelve context items to keep. Keeping a needed one is worth more than it costs to carry a useless one. */
function runKeep(r, pol) {
  let cost = 0
  let kept = 0
  for (let i = 0; i < 12; i++) {
    const age = i / 11
    const refs = r.int(4)
    const sim = r.next()
    const rel = r.chance(clip(0.15 + 0.6 * sim + 0.05 * refs - 0.15 * age))
    const f = [age, refs / 3, clip(sim + 0.15 * r.gauss()), r.next(), r.chance(0.3) ? 1 : 0, 0, 0, 0]
    const keep = pol.keep(f)
    if (rel && !keep) cost += 8
    if (!rel && keep) cost += 1.5
    kept += keep ? 1 : 0
  }
  return cost + 3 * Math.max(0, kept - 6) // a context window is limited: past six items every extra one crowds out the rest
}

/** How many characters of a result to read: too few means reading again, too many is slow. */
function runRead(r, pol, seen) {
  const kind = r.int(4)
  const need = lognormal(r, [800, 3000, 9000, 25000][kind])
  const f = [kind / 3, lg(need * (1 + 0.5 * r.gauss() ** 2), 12), r.chance(0.5) ? 1 : 0, lg(seen.ratio, 3), 0, 0, 0, 0]
  const chars = pol.read(f)
  seen.ratio = need / Math.max(1, chars)
  return chars / 2500 + (chars < need ? 12 : 0)
}

/** How many background agents to allow, given how busy the machine is: too few is slow, too many makes everything stutter. */
function runAgents(r, w, pol) {
  const cpu = clip(w.cpu + 0.2 * r.gauss())
  const f = [cpu, clip(0.3 + 0.7 * r.next()), clip(r.int(6) / 5), clip(cpu * 0.8), r.chance(0.5) ? 1 : 0, 0, 0, 0]
  const k = Math.max(1, Math.min(8, Math.round(pol.agents(f))))
  const over = Math.max(0, cpu + k * 0.12 - 1)
  return 12 / (k / (1 + 3 * over)) + over * 20
}

/** One episode: every kind of decision, several times each, in one hidden world. Costs add up in the same unit. */
function runEpisode(seed, pol, over = {}) {
  const w = worldOf(rng(seed), over)
  const raw = over.obs === 'last' // only the latest observation is given, no running averages: any memory has to be the network's own
  pol.reset?.()
  // Each kind of decision draws from its own stream, so changing one number never reshuffles the random world another is judged on.
  const [rStop, rWait, rTimeout, rKeep, rRead, rAgents] = TYPES.map((_, i) => rng(subSeed(seed, 100 + i)))
  const seen = { heal: 0, lat: 0, max: 0, fail: 0, last: 0, ratio: 1 }
  const c = { stop: 0, wait: 0, timeout: 0, keep: 0, read: 0, agents: 0 }
  for (let i = 0; i < 6; i++) c.stop += runStop(rStop, w, pol)
  for (let i = 0; i < 8; i++) c.wait += runWait(rWait, w, pol, seen, raw)
  for (let i = 0; i < 12; i++) c.timeout += runTimeout(rTimeout, w, pol, seen, raw)
  for (let i = 0; i < 4; i++) c.keep += runKeep(rKeep, pol)
  for (let i = 0; i < 10; i++) c.read += runRead(rRead, pol, seen)
  for (let i = 0; i < 6; i++) c.agents += runAgents(rAgents, w, pol)
  return { ...c, score: -(c.stop + c.wait + c.timeout + c.keep + c.read + c.agents) }
}

/** Fixed numbers: today's, or any other set. Age 0.5 on the keep input is "the six newest of twelve". */
export const fixedPolicy = (k = TODAY) => ({
  stop: (f) => f[2] * 30 >= k.steps,
  wait: () => k.wait,
  timeout: () => k.timeout,
  keep: (f) => f[0] * 11 < k.keep,
  read: () => k.chars,
  agents: () => k.agents,
})

/** The output each kind of decision starts from, so a half-trained network behaves like today's constants. */
export const knobStart = () => [
  0.5,
  unlog(TODAY.wait, RANGE.wait),
  unlog(TODAY.timeout, RANGE.timeout),
  0,
  unlog(TODAY.chars, RANGE.read),
  ((TODAY.agents - 1) / 7) * 2 - 1,
]

/** What each kind of decision does with its network output: a number inside its safe range, or a yes/no. */
export const decisions = (y) => ({
  stop: (f) => y(0, f) <= 0,
  wait: (f) => logmap(y(1, f), RANGE.wait),
  timeout: (f) => logmap(y(2, f), RANGE.timeout),
  keep: (f) => y(3, f) > 0,
  read: (f) => logmap(y(4, f), RANGE.read),
  agents: (f) => 1 + (7 * (clip(y(5, f), -1, 1) + 1)) / 2,
})

/** The input vector: the decision's own features, then which kind of decision it is. */
const inputOf = (x, type, f) => {
  x.fill(0)
  x.set(f, 0)
  x[SLOTS + type] = 1
  return x
}

/** The same decisions made by one network: its type is a one-hot input, and each type reads its own output. */
export function netPolicy(shape, w) {
  const out = new Float64Array(shape.outputs)
  const x = new Float64Array(shape.inputs)
  return decisions((type, f) => forward(shape, w, inputOf(x, type, f), out)[type])
}

/** The same, with a hidden state that carries from one decision to the next: the network can learn to remember. `reset()` forgets, at the start of an episode. */
export function rnnPolicy(shape, w) {
  const out = new Float64Array(shape.outputs)
  const x = new Float64Array(shape.inputs)
  const h = new Float64Array(shape.hidden)
  return { ...decisions((type, f) => forwardRnn(shape, w, inputOf(x, type, f), h, out)[type]), reset: () => h.fill(0) }
}

/**
 * A trainable world with `hidden` hidden units: SLOTS inputs plus one per decision type, one output per type.
 * `recurrent` gives the network a memory; `memory: 'last'` withholds the running averages, so memory can only be the network's own.
 * @param {number} [hidden]
 * @param {{ recurrent?: boolean, memory?: 'stats' | 'last' }} [options]
 */
export function knobWorld(hidden = 16, options = {}) {
  const { recurrent = false, memory = 'stats' } = options
  const shape = { inputs: SLOTS + TYPES.length, hidden, outputs: TYPES.length }
  const bias = recurrent ? rnnOutputBias : outputBias
  return {
    shape,
    params: recurrent ? rnnParams(shape) : undefined,
    features: [...Array.from({ length: SLOTS }, (_, i) => `slot${i}`), ...TYPES.map((t) => `is_${t}`)],
    actions: TYPES,
    safe: 0,
    capability: 'knobs',
    inputSchema: 'knobs.v1',
    vocab: 'knobs.outputs.v1',
    nullAction: null,
    abstainAction: null,
    kind: 'knobs',
    run: (seed, pol, over = {}) => runEpisode(seed, pol, memory === 'last' ? { obs: 'last', ...over } : over),
    policy: (w) => (recurrent ? rnnPolicy(shape, w) : netPolicy(shape, w)),
    // Start where the harness is today, so a half-trained network behaves like today's constants: each output's bias is today's number.
    init(mean) {
      const set = (k, v) => {
        mean[bias(shape, k)] = v
      }
      knobStart().forEach((v, i) => {
        set(i, v)
      })
    },
  }
}
