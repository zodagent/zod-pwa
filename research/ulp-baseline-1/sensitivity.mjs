// How much of the network's queue+bell advantage depends on what an unseen result is worth (the score charges 1.5 per unseen result when it is cleared or dismissed)?
// bun research/ulp-baseline-1/sensitivity.mjs [prices...]   Method: bundle the current code, change only those two charges to read a price, re-evaluate. No retraining.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const here = new URL('.', import.meta.url).pathname
const dir = mkdtempSync(join(tmpdir(), 'ulp-sens-'))
const built = await Bun.build({ entrypoints: [join(here, 'reproduce.mjs')], target: 'bun' })
let code = await built.outputs[0].text()
const clear = 'this.items.filter((n) => !n.read && (n.kind === "finished" || n.kind === "problem")).length'
if (!code.includes(`1.5 * ${clear}`)) throw new Error('the clear charge was not found: the code changed, update this script')
code = code.replace(`1.5 * ${clear}`, `UNSEEN * ${clear}`)
const dismiss = /(if \(!old\.read && \(old\.kind === "finished" \|\| old\.kind === "problem"\)\)\s*this\.cost \+= )1\.5/
if (!dismiss.test(code)) throw new Error('the dismiss charge was not found: the code changed, update this script')
code = `const UNSEEN = Number(process.env.UNSEEN ?? 1.5);\n${code.replace(dismiss, '$1UNSEEN')}`
const file = join(dir, 'run.mjs')
writeFileSync(file, code.replaceAll('import.meta.url', JSON.stringify(`file://${here}reproduce.mjs`)))
for (const price of (process.argv.slice(2).length ? process.argv.slice(2) : ['1.5', '6', '15']).map(Number)) {
  const r = spawnSync('bun', [file, '200'], { env: { ...process.env, UNSEEN: String(price) }, encoding: 'utf8' })
  const [today, one] = r.stdout.split('\n').slice(0, 2).map((l) => JSON.parse(l.slice(l.indexOf('{'))))
  console.log(`unseen result worth ${String(price).padStart(4)}: queue+bell cost  today ${today.costMechanism}  network ${one.costMechanism}  (overall score ${today.score} vs ${one.score})`)
}
