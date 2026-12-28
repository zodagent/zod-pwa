// How much is there to learn? A PRIVILEGED hand-written controller reads the hidden kind of each objective (the oracle inputs) and does the right thing for each kind at once.
// It is not a competitor and no blind controller is judged against it: it measures the CEILING that knowing the hidden state would give, and so how much a blind controller could
// gain by inferring it. If the ceiling is barely above the best blind controllers, this world does not reward inference and cannot tell a blind learner from a tuned reflex.
//   bun run buildScripts/blind/headroom.mjs [--set dev]
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scenario } from '../../src/client/runtime/micro/blind/levels.js'
import { featuresOf, OP, SLOTS } from '../../src/client/runtime/micro/blind/protocol.js'
import { playEpisode, potential } from '../../src/client/runtime/micro/blind/run.js'
import { stats } from '../../src/client/runtime/micro/blind/stats.js'
import { args, EXPERIMENT } from './lib.mjs'
import { loadWorld, seedsFor } from './suites.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const set = a.set ?? 'dev'
const world = loadWorld(dir)
const IDX = Object.fromEntries(featuresOf('oracle').map((f, i) => [f.name, i]))
const order = (op, target = 0, agent = 0) => ({ op, target, agent })
const can = (legal, name, s = 0) => (name === 'wait' ? true : legal.ops[OP[name]] && legal.targets[OP[name]][s])

/** The kind of the objective in slot s, read from the oracle inputs (privileged). */
const kindOf = (obs, s) => [0, 1, 2, 3, 4].find((k) => obs[IDX[`oracle${s}_${k}`]] > 0)

/** What a finished objective of kind k needs: a check unless it is the easy kind, then finishing. */
function wrapUp(obs, legal, s, k) {
  if (k !== 0 && obs[IDX[`status${s}`]] < 1 && can(legal, 'verify', s)) return order(OP.verify, s)
  return can(legal, 'finish', s) ? order(OP.finish, s) : null
}

/** The machine that suits kind k, in order of preference. */
const SUITS = [
  ['tool', 'fast', 'strong'],
  ['strong', 'fast', 'agent'],
  ['fast', 'strong', 'tool'],
  ['agent', 'strong', 'tool'],
]
function work(legal, s, k) {
  for (const m of SUITS[k]) if (can(legal, m, s)) return order(OP[m], s, Math.max(0, legal.agents.findIndex(Boolean)))
  return null
}

function privileged(obs, legal) {
  const slots = Array.from({ length: SLOTS }, (_, s) => s).filter(
    (s) => obs[IDX[`present${s}`]] > 0 && obs[IDX[`status${s}`]] !== -1 && obs[IDX[`status${s}`]] !== 0.33,
  )
  for (const s of slots) {
    const k = kindOf(obs, s)
    if (k === 4) return can(legal, 'stop', s) ? order(OP.stop, s) : order(OP.wait)
    const pick = obs[IDX[`status${s}`]] >= 0.66 ? wrapUp(obs, legal, s, k) : work(legal, s, k)
    if (pick) return pick
  }
  return order(OP.wait)
}

const seeds = seedsFor(set, 100)
const playLevel = (make, level) =>
  seeds.map((sd) => {
    const scn = scenario(level, sd, 'test')
    return playEpisode(scn, sd, make(sd)).measures.score / potential(scn)
  })
const ids = ['tuned', world.championId, 'learned-R-full', 'learned-R-oracle'].filter((id) => world.players[id])
const byLevel = {}
for (const level of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) {
  const priv = playLevel(() => privileged, level)
  byLevel[level] = {
    privileged: stats(priv).mean,
    ...Object.fromEntries(ids.map((id) => [id, stats(playLevel(world.players[id].make, level)).mean])),
  }
}
const pool = (key, levels) => stats(levels.map((l) => byLevel[l][key])).mean
const out = {
  set,
  episodesPerLevel: seeds.length,
  byLevel,
  trained: Object.fromEntries(['privileged', ...ids].map((k) => [k, pool(k, [3, 4, 5, 6, 7, 8])])),
  unseen: Object.fromEntries(['privileged', ...ids].map((k) => [k, pool(k, [9, 10])])),
}
writeFileSync(join(dir, 'reports/headroom.json'), JSON.stringify(out, null, 1))
for (const l of Object.keys(byLevel))
  console.log(
    `L${String(l).padEnd(3)} ceiling ${byLevel[l].privileged.toFixed(3)}  ${ids.map((id) => `${id.replace('learned-', '')} ${byLevel[l][id].toFixed(3)}`).join('  ')}`,
  )
console.log(
  'levels 3-8:',
  JSON.stringify(Object.fromEntries(Object.entries(out.trained).map(([k, v]) => [k, +v.toFixed(3)]))),
)
console.log(
  'levels 9-10:',
  JSON.stringify(Object.fromEntries(Object.entries(out.unseen).map(([k, v]) => [k, +v.toFixed(3)]))),
)
