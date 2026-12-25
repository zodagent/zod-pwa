// Replays the decision notes exported from Settings > Decision notes: bun run micro:replay -- notes.json [--runs 8] [--seed 1] [--out gate.json]
// Says how often a cheap local gate could have skipped the decision-model question, and how often that would have been wrong, on rows it never saw.
import { readFileSync, writeFileSync } from 'node:fs'
import { replay } from '../src/client/runtime/micro/replay.js'

const file = process.argv[2]
if (!file || file.startsWith('--'))
  throw new Error('usage: micro:replay -- notes.json [--runs 8] [--seed 1] [--out gate.json]')
const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`)
  return i > 0 ? process.argv[i + 1] : d
}
const rows = JSON.parse(readFileSync(file, 'utf8'))
const r = replay(rows, { runs: Number(arg('runs', 8)), seed: Number(arg('seed', 1)) })
if (!r.enough) {
  console.log(`not enough notes yet: ${r.cycles} agent cycles, ${r.need} needed. Keep using Zod and export again.`)
  process.exit(0)
}
const pct = (x) => `${(x * 100).toFixed(1)}%`
console.log(
  `${r.cycles} cycles (${pct(r.answerShare)} ended in an answer); trained on ${r.split.train}, picked on ${r.split.pick}, checked on the newest ${r.split.newest}`,
)
console.log('\non the newest cycles, which nothing was trained or picked on:')
console.log(' policy                          questions per cycle   skipped   answered too early (of the skips)')
for (const [k, m] of Object.entries(r.newest))
  console.log(
    ` ${k.padEnd(31)} ${m.cost.toFixed(2).padStart(19)}   ${pct(m.skipRate).padStart(7)}   ${pct(m.wrongSkipRate).padStart(10)}`,
  )
console.log(`\ndecision-model questions saved by the learned gate: ${pct(r.callsSaved)}`)
console.log(
  `verdict: ${r.verdict.ship ? 'SHIP' : 'DO NOT SHIP'}${r.verdict.reasons.length ? `: ${r.verdict.reasons.join('; ')}` : ''}`,
)
const out = arg('out')
if (out) {
  writeFileSync(out, `${JSON.stringify(r.package)}\n`)
  console.log(`saved the gate to ${out}`)
}
