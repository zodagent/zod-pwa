// The long-running testing lab, in the manner of TigerBeetle's simulator: generate worlds (a level, a random fault schedule, random machine reliabilities), generate controllers
// (random, hand-written, untrained networks, with attacks on what they sense), run each episode under the full contract, record every transition's coverage, and keep any
// violation as a replayable fixture (the scenario, the seed, the controller's own orders up to the failure). Reports what was exercised AND what was not.
//   bun run buildScripts/blind/stress.mjs [--episodes 4000] [--base 0] [--workers 8]
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContractViolation, checkedStep, fingerprint } from '../../src/client/runtime/micro/blind/contract.js'
import { netPolicy, shapeFor } from '../../src/client/runtime/micro/blind/controller.js'
import {
  alwaysStrong,
  dropout,
  garbage,
  memoryCorruption,
  noisy,
  repeating,
  stale,
} from '../../src/client/runtime/micro/blind/faults.js'
import { scenario } from '../../src/client/runtime/micro/blind/levels.js'
import { COMPETITORS, makeRandom } from '../../src/client/runtime/micro/blind/policies.js'
import { encode, OPS, SENSE } from '../../src/client/runtime/micro/blind/protocol.js'
import { SENSE_ALL } from '../../src/client/runtime/micro/blind/run.js'
import { createEpisode, legalActions, observe } from '../../src/client/runtime/micro/blind/world.js'
import { rng } from '../../src/client/runtime/micro/rng.js'
import { args, EXPERIMENT, openLog, revision } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const ATTACKS = [
  ['none', null],
  ['stale-2', stale(2)],
  ['dropout-0.2', dropout(0.2)],
  ['noise-0.3', noisy(0.3)],
  ['repeat-0.3', repeating(0.3)],
  ['garbage-0.15', garbage(0.15)],
  ['always-strong', alwaysStrong],
  [
    'memory-scramble',
    memoryCorruption(
      Array.from({ length: 18 }, (_, i) => 48 + i),
      8,
      'scramble',
    ),
  ],
]

/** A random fault schedule, from none to everything at once and beyond what any level trains on. */
function randomFaults(r, base) {
  const on = (p, hi) => (r.chance(p) ? r.next() * hi : 0)
  return {
    ...base,
    spurious: on(0.5, 0.25),
    delay: on(0.5, 0.5),
    vanish: on(0.3, 0.06),
    valueChange: on(0.3, 0.2),
    lieProgress: on(0.3, 0.4),
    restart: on(0.3, 0.08),
    depChange: on(0.3, 0.15),
    exhaustAt: r.chance(0.2) ? r.int(80) : -1,
  }
}

/** A random controller: one of the hand-written ones (settings drawn at random), a random one, or an untrained network of a random sensory variant. */
function randomController(r) {
  const kind = r.int(3)
  if (kind === 0) return { id: 'random', make: (seed) => makeRandom(seed) }
  if (kind === 1) {
    const opts = {
      escalateAfter: r.int(4),
      stopAfter: 1 + r.int(4),
      useFast: r.chance(0.5),
      verify: ['always', 'never', 'cheap'][r.int(3)],
      ask: r.chance(0.5),
      skill: r.chance(0.5),
      cache: r.chance(0.5),
      routine: r.chance(0.5),
      split: [0.3, 0.6, 9][r.int(3)],
      agentFirst: [-1, 0.5, 9][r.int(3)],
    }
    return { id: `heuristic:${JSON.stringify(opts)}`, make: () => COMPETITORS(opts)[6].make() }
  }
  const sense = Object.keys(SENSE)[r.int(4)]
  const shape = shapeFor(sense, { stateless: r.chance(0.5) })
  const w = Float64Array.from(
    {
      length:
        shape.inputs * shape.hidden +
        shape.hidden * shape.hidden +
        shape.hidden +
        shape.hidden * shape.outputs +
        shape.outputs,
    },
    () => r.gauss() * (0.1 + r.next() * 0.6),
  )
  return {
    id: `net:${sense}${shape.stateless ? '-stateless' : ''}:${fingerprint(Array.from(w.subarray(0, 40)).join(','))}`,
    make: () => netPolicy(w, shape),
    weights: Array.from(w),
    shape,
  }
}

/** Run one randomly generated episode under the contract; returns what it covered, or the violation with a fixture to replay it. */
function episode(i, base) {
  const master = (base + i) * 7919 + 13
  const r = rng(master)
  const level = 1 + r.int(10)
  const sd = (r.int(1_000_000) + 1) * 3 + 2
  const scn0 = scenario(level, sd, 'test')
  const scn = {
    ...scn0,
    faults: randomFaults(r, scn0.faults),
    agentsRel: [0.2 + r.next() * 0.78, 0.2 + r.next() * 0.78],
    toolScale: 0.5 + r.next() * 0.6,
  }
  const ctrl = randomController(r)
  const [attackName, attack] = ATTACKS[r.int(ATTACKS.length)]
  const policy = (attack ? attack(ctrl.make) : ctrl.make)(sd)
  const st = createEpisode(scn, sd)
  const orders = []
  const cover = { transitions: 0, accepted: Array(OPS.length).fill(0), refused: 0, faults: {} }
  let first = true
  try {
    while (!st.done) {
      const order = policy(encode(observe(st), SENSE_ALL), legalActions(st), first)
      first = false
      orders.push(order)
      const before = st.stats.invalid
      checkedStep(st, order, { level, seed: sd })
      cover.transitions++
      if (st.stats.invalid > before) cover.refused++
    }
    for (const [k, n] of st.stats.ops.entries()) cover.accepted[k] = n
    cover.faults = st.stats.faults
    return { ok: true, level, sd, ctrl: ctrl.id, attackName, cover, resolved: st.resolved }
  } catch (e) {
    if (!(e instanceof ContractViolation)) throw e
    return {
      ok: false,
      level,
      sd,
      ctrl: ctrl.id,
      attackName,
      problems: e.problems,
      fixture: {
        master,
        level,
        seed: sd,
        scenario: scn,
        controller: ctrl.id,
        attack: attackName,
        orders,
        problems: e.problems,
        at: e.where.t,
      },
    }
  }
}

function run(n, base) {
  const out = {
    episodes: 0,
    transitions: 0,
    refused: 0,
    violations: [],
    ops: Array(OPS.length).fill(0),
    faults: {},
    levels: {},
    attacks: {},
    controllers: {},
    scenarios: new Set(),
  }
  for (let i = 0; i < n; i++) {
    const e = episode(i, base)
    out.episodes++
    out.levels[e.level] = (out.levels[e.level] ?? 0) + 1
    out.attacks[e.attackName] = (out.attacks[e.attackName] ?? 0) + 1
    out.controllers[e.ctrl.split(':')[0]] = (out.controllers[e.ctrl.split(':')[0]] ?? 0) + 1
    out.scenarios.add(`${e.level}:${e.sd}`)
    if (!e.ok) {
      out.violations.push(e.fixture)
      continue
    }
    out.transitions += e.cover.transitions
    out.refused += e.cover.refused
    for (const [k, c] of e.cover.accepted.entries()) out.ops[k] += c
    for (const [k, v] of Object.entries(e.cover.faults)) out.faults[k] = (out.faults[k] ?? 0) + v
  }
  return { ...out, scenarios: out.scenarios.size }
}

if (a.child) {
  console.log(JSON.stringify(run(Number(a.episodes), Number(a.base))))
} else {
  const total = Number(a.episodes ?? 4000)
  const workers = Number(a.workers ?? 8)
  const per = Math.ceil(total / workers)
  const base0 = Number(a.base ?? 0)
  const t0 = Date.now()
  const parts = await Promise.all(
    Array.from(
      { length: workers },
      (_, w) =>
        new Promise((done) => {
          let buf = ''
          const c = spawn(
            'bun',
            [
              'run',
              new URL(import.meta.url).pathname,
              '--child',
              '--episodes',
              String(per),
              '--base',
              String(base0 + w * per),
            ],
            { stdio: ['ignore', 'pipe', 'inherit'] },
          )
          c.stdout.on('data', (d) => (buf += d))
          c.on('exit', () => done(JSON.parse(buf)))
        }),
    ),
  )
  const sum = (k) => parts.reduce((s, p) => s + p[k], 0)
  const merge = (k) =>
    parts.reduce((m, p) => {
      for (const [x, v] of Object.entries(p[k])) m[x] = (m[x] ?? 0) + v
      return m
    }, {})
  const ops = OPS.map((_, k) => parts.reduce((s, p) => s + p.ops[k], 0))
  const faults = merge('faults')
  const violations = parts.flatMap((p) => p.violations)
  const report = {
    revision: revision(),
    episodes: sum('episodes'),
    transitions: sum('transitions'),
    uniqueScenarios: sum('scenarios'),
    refusedOrders: sum('refused'),
    violations: violations.length,
    seconds: Math.round((Date.now() - t0) / 1000),
    effectiveIndependentUnits:
      'unique scenarios (transitions inside an episode are correlated, so the transition count is volume, not independent evidence)',
    opsAccepted: Object.fromEntries(OPS.map((o, k) => [o.name, ops[k]])),
    faultsExercised: faults,
    levels: merge('levels'),
    attacks: merge('attacks'),
    controllers: merge('controllers'),
    notExercised: [
      ...OPS.filter((_, k) => ops[k] === 0).map((o) => `operation ${o.name}`),
      ...['spurious', 'delay', 'vanish', 'valueChange', 'exhaust', 'lieProgress', 'restart', 'depChange']
        .filter((f) => !faults[f])
        .map((f) => `fault ${f}`),
    ],
  }
  mkdirSync(join(dir, 'reports'), { recursive: true })
  mkdirSync(join(dir, 'fixtures/regressions'), { recursive: true })
  const name = a.name ?? `stress-${base0}`
  writeFileSync(join(dir, `reports/${name}.json`), JSON.stringify(report, null, 1))
  const log = openLog(join(dir, 'logs/stress.jsonl'))
  log.write({ type: 'stress', name, ...report })
  for (const v of violations) {
    const id = fingerprint(JSON.stringify([v.scenario.level, v.seed, v.problems[0]]))
    writeFileSync(join(dir, `fixtures/regressions/${id}.json`), JSON.stringify(v))
    log.write({ type: 'violation', id, level: v.level, seed: v.seed, problems: v.problems })
  }
  console.log(
    JSON.stringify(
      { ...report, opsAccepted: undefined, levels: undefined, attacks: undefined, controllers: undefined },
      null,
      1,
    ),
  )
}
