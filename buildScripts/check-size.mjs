// File-size ratchet: no source file may exceed MAX lines, and the files that already do
// (listed in buildScripts/size-baseline.json) may not grow. Run `bun run check:size -- --update`
// after splitting a file to lower its recorded size.

import { execSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const MAX = 600
const BASELINE = new URL('./size-baseline.json', import.meta.url)
const files = execSync("git ls-files 'src/**/*.js' 'extension/**/*.js' 'buildScripts/*' 'tests/**/*.js'", {
  encoding: 'utf8',
})
  .split('\n')
  // a file deleted in the working tree is still listed by git until the deletion is staged: it has no size
  .filter((f) => /\.(m?js)$/.test(f) && !/extension\/chrome\/(render|logo)\.js$/.test(f) && existsSync(f))

const sizes = Object.fromEntries(files.map((f) => [f, readFileSync(f, 'utf8').split('\n').length]))
const over = Object.fromEntries(Object.entries(sizes).filter(([, n]) => n > MAX))

if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, `${JSON.stringify(over, null, 2)}\n`)
  console.log(`baseline updated: ${Object.keys(over).length} files over ${MAX} lines`)
  process.exit(0)
}

let baseline = {}
try {
  baseline = JSON.parse(readFileSync(BASELINE, 'utf8'))
} catch {}

const bad = Object.entries(over).filter(([f, n]) => n > (baseline[f] ?? MAX))
for (const [f, n] of bad) console.error(`${f}: ${n} lines (limit ${baseline[f] ?? MAX}) — split it`)
if (bad.length) process.exit(1)
console.log(`size ok (${Object.keys(over).length} legacy files over ${MAX} lines, none growing)`)
