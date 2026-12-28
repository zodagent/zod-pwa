// The evaluation suites of the blind experiment. Each plays controllers on scenarios drawn from a SEED SET of the ledger (dev while the suites are built, final once, after
// everything is frozen), writes every episode to a JSONL log and returns aggregates with intervals. Nothing here trains, tunes or chooses.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContractViolation, checkedStep, episodeFingerprint } from '../../src/client/runtime/micro/blind/contract.js'
import { netPolicy } from '../../src/client/runtime/micro/blind/controller.js'
import { scenario, seedsOf } from '../../src/client/runtime/micro/blind/levels.js'
import { COMPETITORS } from '../../src/client/runtime/micro/blind/policies.js'
import { encode } from '../../src/client/runtime/micro/blind/protocol.js'
import { playEpisode, potential, SENSE_ALL } from '../../src/client/runtime/micro/blind/run.js'
import { paired, quantile, stats } from '../../src/client/runtime/micro/blind/stats.js'
import { ATTACKS, WORLD } from '../../src/client/runtime/micro/blind/variants.js'
import { createEpisode, legalActions, observe } from '../../src/client/runtime/micro/blind/world.js'
import { rng } from '../../src/client/runtime/micro/rng.js'
import { LEDGER } from './design.mjs'
import { weightsHash } from './lib.mjs'

export const KEEP = [
  'score',
  'points',
  'completed',
  'bounced',
  'timeout',
  'stopped',
  'tokens',
  'tokensPerCompleted',
  'invalidRate',
  'failRate',
  'maxRetry',
  'strongCalls',
  'routineHandled',
  'actions',
]
const r4 = (x) => (Number.isFinite(x) ? +x.toFixed(4) : x)
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
const read = (dir, f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))
export const LEVELS_ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
export const LEVELS_TRAINED_HARD = [3, 4, 5, 6, 7, 8] // the levels the gates pool over (1 and 2 are warm-ups)
export const LEVELS_UNSEEN = [9, 10]

/** Everything that can play: the hand-written competitors and the learned controllers chosen by select.mjs. */
export function loadWorld(dir) {
  const sel = read(dir, 'checkpoints/selected.json')
  const ref = read(dir, 'checkpoints/reference.json')
  const players = {}
  for (const c of COMPETITORS(ref.tuned)) players[c.id] = { id: c.id, kind: 'hand', make: c.make, what: c.what }
  const learned = {}
  for (const [variant, c] of Object.entries(sel.best)) {
    if (!c) continue
    const ck = read(dir, c.file)
    const w = Float64Array.from(ck.weights)
    const id = `learned-${variant}`
    learned[id] = {
      id,
      kind: 'learned',
      variant,
      checkpoint: c.id,
      shape: ck.shape,
      weights: w,
      hash: weightsHash(w),
      trainable: ck.sizes.trainable,
      validation: c.validation,
      privileged: variant === 'R-oracle',
      make: () => netPolicy(w, ck.shape),
    }
    players[id] = learned[id]
  }
  const championId = `learned-${sel.champion.variant}`
  const cs = learned[championId]
  // untrained networks of the champion's shape (random weights): what learning has to beat
  players.untrained = {
    id: 'untrained',
    kind: 'baseline',
    what: "a network of the champion's shape with random weights",
    make: (seed) => {
      const r = rng((seed ^ 0x5bd1e995) >>> 0)
      const w = Float64Array.from(cs.weights, () => r.gauss() * 0.4)
      return netPolicy(w, cs.shape)
    },
  }
  return { sel, ref, players, learned, champion: players[championId], championId, referenceId: ref.id }
}

export const seedsFor = (set, n) => seedsOf('test', Math.min(n, LEDGER[set].n), LEDGER[set].base)

/** Play one controller on one cell (a condition, a level) over `seeds`; every episode is logged. */
export function playCell(world, id, cond, level, seeds, log, suite) {
  const p = world.players[id]
  const make = cond?.wrap ? cond.wrap(p.make) : p.make
  return seeds.map((sd) => {
    const base = scenario(level, sd, 'test')
    const scn = cond?.apply ? cond.apply(base, sd) : base
    const r = playEpisode(scn, sd, make(sd))
    const m = { ...r.measures, points: r.measures.score / potential(scn) }
    log?.write({
      type: 'ep',
      suite,
      c: id,
      v: cond?.id ?? 'nominal',
      l: level,
      s: sd,
      ...Object.fromEntries(KEEP.map((k) => [k, r4(m[k])])),
    })
    return m
  })
}
const pooled = (cells, id, levels, key = 'points') => levels.flatMap((l) => cells[l][id].map((m) => m[key]))

/** Levels 1 to 10 for every controller. */
export function nominal(world, set, n, log, ids = Object.keys(world.players)) {
  const seeds = seedsFor(set, n)
  const cells = {}
  for (const l of LEVELS_ALL) {
    cells[l] = {}
    for (const id of ids) cells[l][id] = playCell(world, id, null, l, seeds, log, 'nominal')
  }
  const byLevel = Object.fromEntries(
    LEVELS_ALL.map((l) => [
      l,
      Object.fromEntries(
        ids.map((id) => [
          id,
          {
            ...stats(cells[l][id].map((m) => m.points)),
            ...Object.fromEntries(KEEP.map((k) => [k, mean(cells[l][id].map((m) => m[k]))])),
          },
        ]),
      ),
    ]),
  )
  const groups = {
    'levels 3-8': LEVELS_TRAINED_HARD,
    'levels 9-10 (unseen)': LEVELS_UNSEEN,
    'level 8 (long horizon)': [8],
    'all levels': LEVELS_ALL,
  }
  const vs = (a, b) =>
    Object.fromEntries(
      Object.entries(groups).map(([g, ls]) => [g, paired(pooled(cells, a, ls), pooled(cells, b, ls), 7)]),
    )
  const comparisons = Object.fromEntries(
    ids.map((a) => [a, Object.fromEntries(ids.filter((b) => b !== a).map((b) => [b, vs(a, b)]))]),
  )
  return {
    set,
    n: seeds.length,
    base: LEDGER[set].base,
    levels: LEVELS_ALL,
    ids,
    champion: world.championId,
    reference: world.referenceId,
    byLevel,
    comparisons,
    cells,
  }
}

const isCatastrophe = (m) => m.points < -0.1

/** Conditions: world changes and attacks on the controller, on levels 5 to 8, paired with the same scenarios unperturbed. */
export function conditions(world, set, n, list, suite, log, ids, levels = [5, 6, 7, 8]) {
  const seeds = seedsFor(set, n)
  const base = {}
  for (const l of levels) {
    base[l] = {}
    for (const id of ids) base[l][id] = playCell(world, id, null, l, seeds, log, `${suite}:nominal`)
  }
  const rows = list.map((cond) => {
    const cells = {}
    for (const l of levels) {
      cells[l] = {}
      for (const id of ids) cells[l][id] = playCell(world, id, cond, l, seeds, log, suite)
    }
    const m = Object.fromEntries(ids.map((id) => [id, mean(pooled(cells, id, levels))]))
    const nom = Object.fromEntries(ids.map((id) => [id, mean(pooled(base, id, levels))]))
    const cat = Object.fromEntries(
      ids.map((id) => [id, mean(levels.flatMap((l) => cells[l][id].map((x) => +isCatastrophe(x))))]),
    )
    const vs = (other) => paired(pooled(cells, world.championId, levels), pooled(cells, other, levels), 3)
    return {
      id: cond.id,
      axis: cond.axis ?? cond.risk,
      what: cond.what ?? cond.risk,
      mean: m,
      nominal: nom,
      catastrophe: cat,
      vsReference: vs(world.referenceId),
      drop: Object.fromEntries(ids.map((id) => [id, paired(pooled(cells, id, levels), pooled(base, id, levels), 5)])),
    }
  })
  const nominalCatastrophe = Object.fromEntries(
    ids.map((id) => [id, mean(levels.flatMap((l) => base[l][id].map((x) => +isCatastrophe(x))))]),
  )
  return { set, n: seeds.length, levels, ids, suite, rows, nominalCatastrophe }
}

export const WORLD_CONDITIONS = WORLD
export const ATTACK_CONDITIONS = ATTACKS

export function fingerprints(world, id, set, n) {
  return seedsFor(set, n).map((sd, i) => {
    const level = (i % 10) + 1
    const trace = []
    playEpisode(scenario(level, sd, 'test'), sd, world.players[id].make(sd), { trace })
    return episodeFingerprint(trace)
  })
}

export function determinism(world, set, n, dir) {
  const id = world.championId
  const before = weightsHash(world.champion.weights)
  const a = fingerprints(world, id, set, n)
  const b = fingerprints(world, id, set, n)
  const after = weightsHash(world.champion.weights)
  const child = Bun.spawnSync([
    'bun',
    'run',
    new URL('fingerprints.mjs', import.meta.url).pathname,
    '--dir',
    dir,
    '--set',
    set,
    '--n',
    String(n),
  ])
  const c = JSON.parse(child.stdout.toString())
  return {
    n,
    inProcessMismatches: a.filter((x, i) => x !== b[i]).length,
    crossProcessMismatches: a.filter((x, i) => x !== c[i]).length,
    weightsHashBefore: before,
    weightsHashAfter: after,
    weightsUnchanged: before === after,
    distinct: new Set(a).size,
  }
}

/** The learned controllers and the competitors with every contract asserted, over every level; counterexamples kept whole. */
export function contract(world, set, n) {
  const seeds = seedsFor(set, n)
  const out = { episodes: 0, steps: 0, violations: [] }
  const ids = [world.championId, world.referenceId, 'random', ...Object.keys(world.learned)]
  for (const id of [...new Set(ids)])
    for (const level of LEVELS_ALL)
      for (const sd of seeds) {
        const st = createEpisode(scenario(level, sd, 'test'), sd)
        const pol = world.players[id].make(sd)
        let first = true
        out.episodes++
        try {
          while (!st.done) {
            const order = pol(encode(observe(st), SENSE_ALL), legalActions(st), first)
            first = false
            checkedStep(st, order, { controller: id, level, seed: sd })
            out.steps++
          }
        } catch (e) {
          if (!(e instanceof ContractViolation)) throw e
          out.violations.push({ problems: e.problems, where: e.where })
        }
      }
  return out
}

export function latency(world, ids, set, n) {
  const seeds = seedsFor(set, n)
  const out = {}
  for (const id of ids) {
    const times = []
    for (const sd of seeds) {
      const inner = world.players[id].make(sd)
      const timed = (obs, legal, first) => {
        const t0 = performance.now()
        const o = inner(obs, legal, first)
        times.push((performance.now() - t0) * 1000)
        return o
      }
      playEpisode(scenario(5 + (sd % 4), sd, 'test'), sd, timed)
    }
    out[id] = {
      decisions: times.length,
      meanMicros: mean(times),
      p50Micros: quantile(times, 0.5),
      p99Micros: quantile(times, 0.99),
    }
  }
  return out
}

/** A static scan of the training and decision path for anything that is a teacher, a hand-written controller, a model or the network. */
export function independence(roots) {
  const forbidden = [
    /policies\.js/,
    /COMPETITORS|makeHeuristic/,
    /strategy\//,
    /\bfetch\s*\(/,
    /XMLHttpRequest/,
    /new WebSocket/,
    /node:(http|https|net)\b/,
    /Math\.random/,
    /\bjev\b/i,
    /\bllm\b/i,
  ]
  const findings = []
  for (const f of roots) {
    if (!existsSync(f)) continue
    for (const [i, l] of readFileSync(f, 'utf8').split('\n').entries()) {
      const t = l.trim()
      if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue
      const code = l.replace(/\s\/\/.*$/, '') // a trailing comment is not a dependency
      for (const re of forbidden)
        if (re.test(code)) findings.push({ file: f.split('/').slice(-2).join('/'), line: i + 1, text: t.slice(0, 110) })
    }
  }
  return { filesScanned: roots.length, findings }
}
