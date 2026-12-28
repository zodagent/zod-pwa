// Does the lab CATCH anything? A stress lab that reports zero violations proves nothing unless it is known to find them. This corrupts the simulator's state in twelve
// different ways, at random ticks of random episodes, and checks that the contract throws on the very step where the corruption is present. Each undetected corruption is a
// hole in the contract; the detection rate per corruption goes into the report.
//   bun run buildScripts/blind/selftest.mjs [--episodes 400]
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContractViolation, checkedStep } from '../../src/client/runtime/micro/blind/contract.js'
import { scenario } from '../../src/client/runtime/micro/blind/levels.js'
import { makeRandom } from '../../src/client/runtime/micro/blind/policies.js'
import { encode } from '../../src/client/runtime/micro/blind/protocol.js'
import { SENSE_ALL } from '../../src/client/runtime/micro/blind/run.js'
import { createEpisode, legalActions, observe } from '../../src/client/runtime/micro/blind/world.js'
import { rng } from '../../src/client/runtime/micro/rng.js'
import { args, EXPERIMENT } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const open = (st) => st.objs.filter(Boolean)
/** [name, a function that corrupts the state and returns false if the state offers nothing to corrupt] */
const CORRUPTIONS = [
  [
    'tokens leak',
    (st) => {
      st.tokens += 0.5
      return true
    },
  ],
  [
    'context overflow',
    (st) => {
      st.ctx = 1.4
      return true
    },
  ],
  [
    'negative quota',
    (st) => {
      st.quota = -1
      return true
    },
  ],
  [
    'progress beyond the work',
    (st) =>
      corrupt(st, (o) => {
        o.progress = o.work + 2
      }),
  ],
  [
    'duplicate objective id',
    (st) =>
      open(st).length > 1 &&
      corrupt(st, () => {
        open(st)[1].uid = open(st)[0].uid
      }),
  ],
  [
    'an agent busy for nobody',
    (st) => {
      Object.assign(st.agents[0], { busy: true, uid: -1 })
      return true
    },
  ],
  [
    'an in-flight step already late',
    (st) =>
      corrupt(st, (o) => {
        o.fl = { op: 'strong', until: st.t - 3, ok: true, agent: -1 }
      }),
  ],
  [
    'a resolved objective miscounted',
    (st) => {
      st.resolved += 1
      return true
    },
  ],
  [
    'a reward component with the wrong sign',
    (st) => {
      st.acc.completed = -1
      return true
    },
  ],
  [
    'verified but unfinished',
    (st) =>
      corrupt(st, (o) => {
        o.progress = 0
        o.verified = true
      }),
  ],
  [
    'a dependency on a younger objective',
    (st) =>
      corrupt(st, (o) => {
        o.dep = 99999
      }),
  ],
  [
    'an overdue bounce',
    (st) => {
      st.bounces.push({ at: st.t - 2, v: 1 })
      return true
    },
  ],
]
/** Corrupt the first open objective; false if there is none to corrupt. */
function corrupt(st, f) {
  const o = open(st)[0]
  if (!o) return false
  f(o)
  return true
}

const n = Number(a.episodes ?? 400)
const results = Object.fromEntries(CORRUPTIONS.map(([k]) => [k, { injected: 0, detected: 0 }]))
for (const [name, apply] of CORRUPTIONS) {
  for (let i = 0; i < n; i++) {
    const r = rng(i * 31 + CORRUPTIONS.findIndex((c) => c[0] === name))
    const level = 1 + r.int(10)
    const sd = (r.int(100000) + 1) * 3 + 2
    const st = createEpisode(scenario(level, sd, 'test'), sd)
    const policy = makeRandom(sd)
    const at = r.int(Math.min(20, st.scn.T - 1))
    let first = true
    for (let t = 0; !st.done; t++) {
      const order = policy(encode(observe(st), SENSE_ALL), legalActions(st), first)
      first = false
      let injected = false
      if (t === at) injected = apply(st)
      try {
        checkedStep(st, order, { selftest: name })
        if (injected) results[name].injected++
      } catch (e) {
        if (!(e instanceof ContractViolation)) throw e
        if (injected) {
          results[name].injected++
          results[name].detected++
        }
        break // an undetected-by-design baseline: a real failure stops the episode
      }
      if (injected) break
    }
  }
}
const rows = Object.entries(results).map(([k, v]) => ({
  corruption: k,
  injected: v.injected,
  detected: v.detected,
  rate: v.injected ? v.detected / v.injected : null,
}))
const out = {
  episodesPerCorruption: n,
  corruptions: CORRUPTIONS.length,
  rows,
  minRate: Math.min(...rows.filter((r) => r.rate !== null).map((r) => r.rate)),
  undetected: rows.filter((r) => r.rate !== null && r.rate < 1).map((r) => r.corruption),
}
writeFileSync(join(dir, 'reports/lab-selftest.json'), JSON.stringify(out, null, 1))
for (const r of rows)
  console.log(
    `${r.corruption.padEnd(40)} injected ${String(r.injected).padStart(4)} detected ${String(r.detected).padStart(4)} ${r.rate === null ? '-' : `${(r.rate * 100).toFixed(0)}%`}`,
  )
console.log(`minimum detection rate: ${out.minRate}; undetected: ${out.undetected.join(', ') || 'none'}`)
