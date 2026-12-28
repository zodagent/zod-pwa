// Evaluate the frozen controllers on a seed set of the ledger and write the logs and reports.
//   dev:    bun run buildScripts/blind/evaluate.mjs --set dev                (exploratory: allowed to look, allowed to repeat)
//   final:  bun run buildScripts/blind/evaluate.mjs --set final --confirm    (confirmatory: needs the pre-registration, runs once)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scenario } from '../../src/client/runtime/micro/blind/levels.js'
import { encode, inputsOf } from '../../src/client/runtime/micro/blind/protocol.js'
import { SENSE_ALL } from '../../src/client/runtime/micro/blind/run.js'
import { createEpisode, observe } from '../../src/client/runtime/micro/blind/world.js'
import { LEDGER } from './design.mjs'
import { args, EXPERIMENT, openGzLog, openLog, revision, sha256 } from './lib.mjs'
import * as S from './suites.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const set = a.set ?? 'dev'
if (!LEDGER[set]?.base) throw new Error('--set must be dev or final')
const want = (s) => !a.suites || String(a.suites).split(',').includes(s)
const sizes = a.quick
  ? { nominal: 20, cond: 10, small: 20 }
  : set === 'final'
    ? { nominal: 400, cond: 200, small: 300 }
    : { nominal: 120, cond: 60, small: 100 }
mkdirSync(join(dir, 'reports'), { recursive: true })
const gatesFile = join(dir, 'gates.json')
if (set === 'final') {
  if (a.quick) throw new Error('--quick is for plumbing checks only')
  if (!a.confirm) throw new Error('the final set is confirmatory: pass --confirm')
  const reg = join(dir, 'reports/preregistration.json')
  if (!existsSync(reg) || !existsSync(gatesFile))
    throw new Error('no pre-registration: write gates.json and run preregister.mjs first')
  const pre = JSON.parse(readFileSync(reg, 'utf8'))
  if (pre.gatesHash !== sha256(readFileSync(gatesFile, 'utf8')))
    throw new Error('gates.json changed after it was pre-registered')
  const lock = join(dir, 'logs/final/LOCK.json')
  if (existsSync(lock) && !a.force)
    throw new Error('the final evaluation has already been run (logs/final/LOCK.json): the held-out set is spent')
  mkdirSync(join(dir, 'logs/final'), { recursive: true })
  writeFileSync(
    lock,
    JSON.stringify({
      at: new Date().toISOString(),
      gatesHash: pre.gatesHash,
      championHash: pre.championHash,
      revision: revision(),
      forced: !!a.force,
    }),
  )
}
const world = S.loadWorld(dir)
if (set === 'final') {
  const pre = JSON.parse(readFileSync(join(dir, 'reports/preregistration.json'), 'utf8'))
  if (pre.championHash !== world.champion.hash || pre.reference !== world.referenceId)
    throw new Error('the champion or the reference is not the one that was pre-registered')
}
const runlog = openLog(join(dir, `logs/${set}/run.jsonl`), {
  type: 'run',
  set,
  ledger: LEDGER[set],
  sizes,
  champion: { id: world.champion.checkpoint, variant: world.champion.variant, hash: world.champion.hash },
  reference: world.referenceId,
  revision: revision(),
  gatesHash: existsSync(gatesFile) ? sha256(readFileSync(gatesFile, 'utf8')) : null,
})
const strip = ({ cells, ...rest }) => rest
const save = (name, obj) => {
  writeFileSync(join(dir, `reports/${set}-${name}.json`), JSON.stringify(obj))
  runlog.write({ type: 'report', name, bytes: JSON.stringify(obj).length })
  console.log(`${set}: ${name} written`)
}
const gz = (name) => openGzLog(join(dir, `logs/${set}/episodes-${name}.jsonl.gz`))
const nonPrivileged = Object.values(world.learned)
  .filter((l) => !l.privileged)
  .map((l) => l.id)
const focus = [
  ...new Set([
    world.championId,
    world.referenceId,
    'untrained',
    'random',
    'greedy',
    'conservative',
    'aggressive',
    'efficient',
    'delegator',
    'tuned',
    ...nonPrivileged,
  ]),
]

if (want('nominal')) {
  const log = gz('nominal')
  save('nominal', strip(S.nominal(world, set, sizes.nominal, log)))
  log.close()
}
for (const [name, list] of [
  ['world', S.WORLD_CONDITIONS],
  ['attacks', S.ATTACK_CONDITIONS],
]) {
  if (!want(name)) continue
  const log = gz(name)
  save(name, S.conditions(world, set, sizes.cond, list, name, log, focus))
  log.close()
}
if (want('leak')) {
  // the controller is blind: changing what is hidden (kinds, defects, agent reliability, future arrivals) must not change what it senses at the start
  let mismatches = 0
  let checked = 0
  for (const sd of S.seedsFor(set, sizes.small)) {
    const level = 1 + (sd % 10)
    const scn = scenario(level, sd, 'test')
    const x = createEpisode(scn, sd)
    const y = createEpisode(scn, sd)
    for (const o of y.objs) if (o) Object.assign(o, { type: (o.type + 1) % 5, defect: true })
    for (const ag of y.agents) ag.rel = 0.01
    for (const p of y.pending) p.type = (p.type + 2) % 5
    const n = inputsOf('full')
    const [u, v] = [encode(observe(x), SENSE_ALL), encode(observe(y), SENSE_ALL)]
    checked++
    for (let i = 0; i < n; i++) if (u[i] !== v[i]) mismatches++
  }
  save('leak', { scenarios: checked, mismatches })
}
if (want('determinism')) save('determinism', S.determinism(world, set, sizes.small, dir))
if (want('contract')) save('contract', S.contract(world, 'dev', set === 'final' ? 60 : 12))
if (want('latency')) save('latency', S.latency(world, [world.championId, world.referenceId], set, 60))
if (want('independence')) {
  const here = new URL('.', import.meta.url).pathname
  const micro = new URL('../../src/client/runtime/micro/blind/', import.meta.url).pathname
  const roots = [
    ...['protocol', 'machines', 'world', 'levels', 'controller', 'contract', 'run', 'faults', 'stats', 'variants'].map(
      (f) => `${micro}${f}.js`,
    ),
    `${here}learn.js`,
    `${here}train-run.mjs`,
    `${here}train-all.mjs`,
    `${here}design.mjs`,
  ]
  save('independence', S.independence(roots))
}
runlog.write({ type: 'done' })
