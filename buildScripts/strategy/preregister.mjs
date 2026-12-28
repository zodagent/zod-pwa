// Pre-registration: record, before the final evaluation exists, exactly which gates and which frozen controller it will be judged by. The record is a hash of gates.json and
// of the champion's weights, with the time and the code revision; evaluate.mjs --set final refuses to run unless the hash still matches.
//   bun run buildScripts/strategy/preregister.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { args, EXPERIMENT, openLog, revision, sha256 } from './lib.mjs'

const a = args()
const dir = a.dir ?? EXPERIMENT
if (existsSync(join(dir, 'logs/final/LOCK.json')))
  throw new Error('the final evaluation has already run: it is too late to pre-register')
const sel = JSON.parse(readFileSync(join(dir, 'checkpoints/selected.json'), 'utf8'))
const rec = {
  type: 'preregistration',
  at: new Date().toISOString(),
  gatesHash: sha256(readFileSync(join(dir, 'gates.json'), 'utf8')),
  championHash: sel.chosen.champion.weightsHash,
  champion: sel.chosen.champion.id,
  reference: JSON.parse(readFileSync(join(dir, 'checkpoints/reference.json'), 'utf8')).id,
  revision: revision(),
  finalSeeds: 'LEDGER.final in buildScripts/strategy/design.mjs',
}
writeFileSync(join(dir, 'reports/preregistration.json'), JSON.stringify(rec, null, 1))
openLog(join(dir, 'logs/preregistration.jsonl')).write(rec)
console.log(`pre-registered: gates ${rec.gatesHash.slice(0, 12)}, champion ${rec.champion} (${rec.championHash})`)
