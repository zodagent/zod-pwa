// What the decision records v2 hold: bun run micro:records -- notes.json   (notes exported from Settings > Data > Decision notes)
import { readFileSync } from 'node:fs'
import { recordReport } from '../src/client/runtime/micro/record-report.js'

const file = process.argv[2]
if (!file) throw new Error('usage: micro:records -- notes.json')
const r = recordReport(JSON.parse(readFileSync(file, 'utf8')))
const pct = (x) => `${(x * 100).toFixed(0)}%`
if (!r.v2) {
  console.log(`${r.cycles} cycle notes, none with v2 fields yet. Use Zod with decision notes on, then export again.`)
  process.exit(0)
}
console.log(`${r.v2} of ${r.cycles} cycle notes carry v2 records`)
console.log(
  `field coverage: ${Object.entries(r.coverage)
    .map(([k, v]) => `${k} ${pct(v)}`)
    .join(', ')}`,
)
console.log(`logged by a deterministic policy: ${pct(r.deterministicLogging)}`)
console.log(
  "\nthe decision model's confidence in the step it chose, against whether the next cycle shows the step worked:",
)
for (const b of r.calibration)
  console.log(
    `  ${b.from.toFixed(2)}..${b.to.toFixed(2)}: ${String(b.calls).padStart(4)} calls, next step known for ${String(b.next).padStart(4)}, worked ${b.next ? pct(b.worked / b.next) : '-'}`,
  )
const p = r.repeats
console.log(
  `\ncalls to a tool that already ran in the run: ${p.n} (${pct(p.share)} of calls); earlier results had changed between repeats in ${pct(p.changedBefore)}, a changing call ran since in ${pct(p.writesSince)}, arguments already read in ${pct(p.argsKnown)}`,
)
console.log(`\nwhat these records cannot say yet:\n${r.limits.map((l) => `  - ${l}`).join('\n')}`)
