// Evaluate the frozen controllers on a seed set of the ledger and write the logs and reports.
//   dev:    bun run buildScripts/strategy/evaluate.mjs --set dev                 (exploratory: allowed to look, allowed to repeat)
//   final:  bun run buildScripts/strategy/evaluate.mjs --set final --confirm     (confirmatory: refuses to run unless the gates were pre-registered, and runs once)
// Every episode goes to logs/<set>/*.jsonl.gz (zcat to read); aggregates go to reports/<set>-<suite>.json.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { audit } from './audit.mjs'
import { LEDGER } from './design.mjs'
import { args, EXPERIMENT, openGzLog, openLog, revision, sha256 } from './lib.mjs'
import * as S from './suites.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
const set = a.set ?? 'dev'
if (!LEDGER[set]?.base) throw new Error('--set must be dev or final')
const only = a.suites ? String(a.suites).split(',') : null
const want = (s) => !only || only.includes(s)
const sizes = a.quick
  ? { nominal: 30, cond: 12, small: 24, contract: 6 } // a plumbing check only: far too small to mean anything
  : set === 'final'
    ? { nominal: 500, cond: 300, small: 300, contract: 250 }
    : { nominal: 200, cond: 100, small: 120, contract: 40 }
mkdirSync(join(dir, 'reports'), { recursive: true })
const gatesFile = join(dir, 'gates.json')

if (set === 'final' && a.quick) throw new Error('--quick is for plumbing checks, not the final evaluation')
if (set === 'final') {
  const reg = join(dir, 'reports/preregistration.json')
  if (!a.confirm) throw new Error('the final set is confirmatory: pass --confirm')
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

const world = await S.loadWorld(dir)
if (set === 'final') {
  const pre = JSON.parse(readFileSync(join(dir, 'reports/preregistration.json'), 'utf8'))
  if (pre.championHash !== world.champion.hash || pre.reference !== world.referenceId)
    throw new Error('the champion or the reference is not the one that was pre-registered')
}
const head = {
  type: 'run',
  set,
  ledger: LEDGER[set],
  sizes,
  champion: { id: world.champion.checkpoint, hash: world.champion.hash },
  reference: world.referenceId,
  revision: revision(),
  gatesHash: existsSync(gatesFile) ? sha256(readFileSync(gatesFile, 'utf8')) : null,
}
const runlog = openLog(join(dir, `logs/${set}/run.jsonl`), head)
const strip = ({ cells, ...rest }) => rest
const save = (name, obj) => {
  writeFileSync(join(dir, `reports/${set}-${name}.json`), JSON.stringify(obj))
  runlog.write({ type: 'report', name, bytes: JSON.stringify(obj).length })
  console.log(`${set}: ${name} written`)
}
const gz = (name) => openGzLog(join(dir, `logs/${set}/episodes-${name}.jsonl.gz`))
const catastrophe = existsSync(gatesFile)
  ? (({ score, wrongFinishes }) => ({ score, wrongFinishes }))(
      JSON.parse(readFileSync(gatesFile, 'utf8')).G6_adversarial.catastrophe,
    )
  : undefined
// every controller that is not a score-farming policy: so that under each condition the best hand-written one can be named, not only the reference
const focus = Object.keys(world.players).filter((k) => !k.startsWith('hack:'))

if (want('nominal')) {
  const log = gz('nominal')
  save('nominal', strip(S.nominal(world, set, sizes.nominal, log)))
  log.close()
}
for (const [name, list, suite] of [
  ['generalization', S.GENERALIZATION_CONDITIONS, 'generalization'],
  ['hostile', S.HOSTILE_CONDITIONS, 'hostile'],
  ['invariance', S.INVARIANCE_CONDITIONS, 'invariance'],
]) {
  if (!want(name)) continue
  const log = gz(name)
  save(name, S.conditions(world, set, sizes.cond, list, suite, log, focus, S.LEVELS_MAIN, catastrophe))
  log.close()
}
if (want('hacks')) {
  const log = gz('hacks')
  save('hacks', S.hacks(world, set, sizes.small, log))
  log.close()
}
if (want('candidates')) save('candidates', S.candidates(dir, world, set, sizes.small))
if (want('determinism')) save('determinism', S.determinism(world, set, sizes.small, dir))
if (want('contract')) save('contract', S.contract(world, 'dev', sizes.contract))
if (want('authority')) save('authority', S.authority(world, set === 'final' ? 3000 : 600))
if (want('latency'))
  save(
    'latency',
    S.latency(
      world,
      ['learned-1K', world.referenceId, 'learned-16K'].filter((k) => world.players[k]),
      set,
      60,
    ),
  )
if (want('audit')) {
  const strategyDir = new URL('../../src/client/runtime/micro/strategy', import.meta.url).pathname
  const here = new URL('.', import.meta.url).pathname
  // audit.mjs holds the patterns, so it cannot scan itself; shadow-lab.mjs is scanned separately: it injects scripted stand-ins for the model back-ends, with fake host names
  const excluded = ['audit.mjs', 'shadow-lab.mjs']
  const roots = [
    ...readdirSync(strategyDir)
      .filter((f) => f.endsWith('.js') && f !== 'pack.js')
      .map((f) => join(strategyDir, f)),
    ...readdirSync(here)
      .filter((f) => f.endsWith('.mjs') && !excluded.includes(f))
      .map((f) => join(here, f)),
  ]
  save('audit', audit(roots, excluded))
}
runlog.write({ type: 'done' })
