// What the shadow saw: bun run micro:shadow -- notes.json   (notes exported from Settings > Data > Decision notes)
import { readFileSync } from 'node:fs'
import { shadowReport } from '../src/client/runtime/micro/shadow-report.js'

const file = process.argv[2]
if (!file) throw new Error('usage: micro:shadow -- notes.json')
const r = shadowReport(JSON.parse(readFileSync(file, 'utf8')))
const pct = (x) => `${(x * 100).toFixed(1)}%`
if (!r.shadow) {
  console.log(
    `${r.rows} cycle notes, none with a shadow choice yet. Use Zod with decision notes on, then export again.`,
  )
  process.exit(0)
}
console.log(`${r.shadow} cycles with a shadow choice (of ${r.rows} cycle notes)`)
console.log(
  `replay: ${r.replayed} of ${r.sameWeights} notes made with the current weights give the recorded choice again${r.replayed === r.sameWeights ? '' : '  <-- NOT reproducible'}`,
)
if (r.sameWeights < r.shadow)
  console.log(
    `        (${r.shadow - r.sameWeights} notes were made with other weights and cannot be replayed with these)`,
  )
const versions = Object.keys(r.maps)
console.log(
  `notes by mapping version: ${versions.map((v) => `v${v}: ${r.maps[v]}`).join(', ')}${versions.length > 1 ? '  <-- DIFFERENT MAPPINGS: read the tables below with that in mind, they mix them' : ''}`,
)
console.log('\nthe decision model decided (across) and the network would have chosen (down):')
console.log(`${''.padEnd(10)}${['act', 'answer', 'hand on'].map((k) => k.padStart(9)).join('')}`)
for (const a of ['act', 'answer', 'hand on'])
  console.log(`${a.padEnd(10)}${['act', 'answer', 'hand on'].map((b) => String(r.matrix[a][b]).padStart(9)).join('')}`)
console.log(`\nagreement: ${pct(r.agreement)} of ${r.known} cycles`)
console.log(
  `could the question have been skipped? ${pct(r.couldSkip)} of cycles: the network said "answer" and so did the decision model`,
)
console.log(
  `the network would have ended the run early on ${r.after.premature} cycles; for ${r.after.known} of them the next cycle is known and the step the decision model chose worked ${r.after.worked} times; for ${r.after.unknown} the outcome is not known yet`,
)
console.log(
  '\nThe network was trained in simulation and reads a mapped version of the real state: a mismatch here is information, not yet a fault.',
)
