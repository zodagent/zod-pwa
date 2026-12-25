// The micro-policy lab, headless: bun run micro:lab -- --world decision --runs 12 --seed 1 [--out policy.json]
// --world reflexes trains all six offline reflexes (activity, progress, initiative, memory, interaction, resource); --out is then a folder.
// Trains that many independent policies, picks the best on validation seeds, reports on held-out test seeds and in changed worlds.
import { mkdirSync, writeFileSync } from 'node:fs'
import { REFLEXES } from '../src/client/runtime/micro/reflexes.js'
import { study } from '../src/client/runtime/micro/study.js'

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`)
  return i > 0 ? process.argv[i + 1] : d
}
const world = arg('world', 'decision')
const runs = Number(arg('runs', 8))
const seed = Number(arg('seed', 1))
const testEpisodes = Number(arg('episodes', world === 'pulse' ? 200 : 1000))
const out = arg('out')

if (world === 'reflexes') {
  mkdirSync(out || '.', { recursive: true })
  const n2 = (x, d = 2) => Number(x).toFixed(d)
  const rows = []
  const t1 = performance.now()
  for (const name of REFLEXES) {
    process.stderr.write(`reflex ${name}\n`)
    const r = study({ world: name, runs, seed, testEpisodes: Number(arg('episodes', 300)) })
    rows.push({ name, r })
    if (out) writeFileSync(`${out}/${name}.json`, `${JSON.stringify(r.package)}\n`)
  }
  console.log(
    `\nsix offline reflexes   runs each: ${runs}   master seed: ${seed}   (${n2((performance.now() - t1) / 1000, 1)}s)   score: higher is better, 0 is perfect`,
  )
  console.log(
    '\n reflex        weights  micro score  micro acc   rule score  rule acc   do-nothing score   runs beating rule   verdict',
  )
  for (const { name, r } of rows) {
    const m = r.calibrated || r.micro
    const rule = r.baselines.rule
    const nul = Object.entries(r.baselines).find(([k]) => k.startsWith('always'))[1]
    console.log(
      ` ${name.padEnd(13)} ${String(r.footprint.parameters).padStart(7)}  ${n2(m.score).padStart(11)}  ${n2(m.accuracy * 100, 0).padStart(8)}%  ${n2(rule.score).padStart(11)}  ${n2(rule.accuracy * 100, 0).padStart(7)}%  ${n2(nul.score).padStart(16)}   ${`${r.spread.beatRule}/${runs}`.padStart(17)}   ${r.verdict.ship ? 'SHIP' : 'DO NOT SHIP'}`,
    )
  }
  console.log('\nwhy not shipped:')
  for (const { name, r } of rows) if (!r.verdict.ship) console.log(` ${name}: ${r.verdict.reasons.join('; ')}`)
  console.log(
    '\nwhen the sensors get noisier (0.30) or cleaner (0.05) than they were trained on:   micro score vs rule score',
  )
  for (const { name, r } of rows)
    console.log(
      ` ${name.padEnd(13)} ${r.shifts.map((s) => `${s.label.split(' (')[0]}: ${n2(s.micro.score)} vs ${n2(s.rule.score)}`).join('   ')}`,
    )
  if (out) console.log(`\nsaved six packages to ${out}/`)
  process.exit(0)
}

const t0 = performance.now()
let last = -1
const r = study({
  world,
  runs,
  seed,
  testEpisodes,
  onProgress: (p) => {
    if (p.run !== last && p.g === 0) {
      last = p.run
      process.stderr.write(`training run ${p.run + 1}/${p.runs}\n`)
    }
  },
})
const n = (x, d = 2) => Number(x).toFixed(d)
const pct = (x) => `${n(x * 100, 0)}%`
console.log(
  `\nworld: ${world}   runs: ${runs}   master seed: ${seed}   test episodes: ${testEpisodes}   (${n((performance.now() - t0) / 1000, 1)}s)`,
)
console.log(
  `runs that beat the rule baseline on test seeds: ${r.spread.beatRule}/${runs}   score min/median/max: ${n(r.spread.min, 1)} / ${n(r.spread.median, 1)} / ${n(r.spread.max, 1)}`,
)
const rows = { 'micro (picked on validation)': r.calibrated || r.micro, ...r.baselines }
if (world === 'decision') {
  console.log(
    '\n policy                          success  decision calls  big calls  cost   saved vs ask-every-step  false stop  false done',
  )
  for (const [k, m] of Object.entries(rows)) {
    const s = k.startsWith('micro') ? r.saved.micro : r.saved[k]
    console.log(
      ` ${k.padEnd(31)} ${pct(m.success).padStart(6)}  ${n(m.decisionCalls).padStart(14)}  ${n(m.bigCalls).padStart(9)}  ${n(m.cost).padStart(5)}  ${pct(s).padStart(22)}  ${pct(m.falseStop).padStart(10)}  ${pct(m.falseDone).padStart(10)}`,
    )
  }
} else {
  console.log(
    '\n policy                          beats/hour  wasted calls  late seconds  score   fewer wakeups than 1s beat',
  )
  for (const [k, m] of Object.entries(rows)) {
    const s = k.startsWith('micro') ? r.saved.micro : r.saved[k]
    console.log(
      ` ${k.padEnd(31)} ${n(m.beats, 0).padStart(10)}  ${n(m.wastedCalls).padStart(12)}  ${n(m.lateSeconds, 0).padStart(12)}  ${n(m.score).padStart(6)}  ${pct(s).padStart(26)}`,
    )
  }
}
if (r.calibration.ece) {
  const c = r.calibration
  console.log(
    `\nconfidence: calibrated on held-out episodes, error ${n(c.ece.calibrated, 3)} (a squashed raw margin: ${n(c.ece.rawMarginSquashed, 3)}); abstains below confidence ${c.threshold}`,
  )
  console.log(
    `abstain threshold sweep (own validation set): ${c.sweep.map((s) => `${s.theta}: score ${n(s.score, 1)}, ${n(s.decisionCalls)} calls`).join(' | ')}`,
  )
}
console.log(
  `\nfootprint: ${r.footprint.parameters} weights, ${r.footprint.bytes} bytes of weights, ${r.footprint.jsonBytes} bytes as a package, ${n(r.footprint.microsPerDecision, 2)} microseconds per decision (this machine)`,
)
console.log(
  `verdict: ${r.verdict.ship ? 'SHIP' : 'DO NOT SHIP'}${r.verdict.reasons.length ? `: ${r.verdict.reasons.join('; ')}` : ''}`,
)
console.log('\nthe picked policy in changed worlds (it was NOT trained for these):')
for (const s of r.shifts) {
  const key = world === 'decision' ? 'cost' : 'wastedCalls'
  const ok =
    world === 'decision'
      ? `success ${pct(s.micro.success)} vs rule ${pct(s.rule.success)}`
      : `late ${n(s.micro.lateSeconds, 0)}s vs rule ${n(s.rule.lateSeconds, 0)}s`
  console.log(
    ` ${s.label.padEnd(34)} micro ${key} ${n(s.micro[key])}  rule ${n(s.rule[key])}  ask/1s-beat ${n(s.ref[key])}   ${ok}`,
  )
}
if (out) {
  writeFileSync(out, `${JSON.stringify(r.package)}\n`)
  console.log(`\nsaved the picked policy (${r.package.weights.length} weights) to ${out}`)
}
