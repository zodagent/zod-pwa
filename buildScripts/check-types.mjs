// Type-check ratchet: tsc (checkJs, non-strict) may report no more errors than the recorded baseline.
// Fix errors, then run `bun run check:types -- --update` to lower the baseline.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const BASELINE = new URL('./types-baseline.json', import.meta.url)
const r = spawnSync('bunx', ['tsc', '-p', 'tsconfig.json'], { encoding: 'utf8' })
const count = ((r.stdout || '').match(/error TS\d+/g) || []).length

if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, `${JSON.stringify({ errors: count }, null, 2)}\n`)
  console.log(`baseline updated: ${count} type errors`)
  process.exit(0)
}
let max = Number.POSITIVE_INFINITY
try {
  max = JSON.parse(readFileSync(BASELINE, 'utf8')).errors
} catch {}
if (count > max) {
  console.error(`type errors grew: ${count} > baseline ${max}`)
  process.exit(1)
}
console.log(`types ok: ${count} errors (baseline ${max})`)
