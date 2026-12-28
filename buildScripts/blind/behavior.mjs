// What does the champion actually DO? Order counts per level for the champion and the reference, on development seeds (never the final ones). A description, not a gate: it shows which
// orders a learned controller leans on that the hand-written one leaves alone (or the reverse), so that "it found its own strategy" is a claim about counted orders and not a story.
//   bun run buildScripts/blind/behavior.mjs [--set dev]
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scenario } from '../../src/client/runtime/micro/blind/levels.js'
import { OPS } from '../../src/client/runtime/micro/blind/protocol.js'
import { playEpisode } from '../../src/client/runtime/micro/blind/run.js'
import { args, EXPERIMENT } from './lib.mjs'
import { loadWorld, seedsFor } from './suites.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const set = a.set ?? 'dev'
const world = loadWorld(dir)
const seeds = seedsFor(set, 100)
const ids = ['tuned', world.championId]

/** Orders per episode, by operation, for one controller on one level. */
function profile(id, level) {
  const names = OPS.map((o) => o.name)
  const total = Object.fromEntries(names.map((o) => [o, 0]))
  let ticks = 0
  for (const sd of seeds) {
    const trace = []
    playEpisode(scenario(level, sd, 'test'), sd, world.players[id].make(sd), { trace })
    for (const t of trace) {
      total[names[t.order?.op ?? 0]]++
      ticks++
    }
  }
  const per = Object.fromEntries(Object.entries(total).map(([k, v]) => [k, +(v / seeds.length).toFixed(2)]))
  return { perEpisode: per, ticksPerEpisode: +(ticks / seeds.length).toFixed(1) }
}

const out = { set, episodesPerLevel: seeds.length, champion: world.championId, byLevel: {} }
for (const level of [3, 5, 8, 9, 10]) {
  out.byLevel[level] = Object.fromEntries(ids.map((id) => [id, profile(id, level)]))
  const row = (id) =>
    OPS.map((o) => o.name)
      .filter((o) => o !== 'wait' && out.byLevel[level][id].perEpisode[o] >= 0.5)
      .map((o) => `${o} ${out.byLevel[level][id].perEpisode[o]}`)
      .join(', ')
  console.log(
    `L${level} ticks ${ids.map((id) => out.byLevel[level][id].ticksPerEpisode).join(' / ')}\n  tuned: ${row('tuned')}\n  champ: ${row(world.championId)}`,
  )
}
writeFileSync(join(dir, 'reports/behavior.json'), JSON.stringify(out, null, 1))
