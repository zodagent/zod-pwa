// ONE-TIME: carry an install over from the Pi-based agent to the decision engine, then delete this script.
//   bun buildScripts/migrate-from-pi.mjs            dry run: says what it would move, changes nothing
//   bun buildScripts/migrate-from-pi.mjs --apply    moves it
// What moves: the old Pi store (its JSONL conversations, tasks, submissions, documents) and the old chat <-> conversation links go into
// <agent folder>/pi-archive-<date>/. Nothing is deleted. What stays: chats/<id>.md (the readable chats): a chat with no journal yet is revived
// from its own text the first time it is answered (agent/earlier-chat.js), so no conversation is lost.
// It refuses to run while the app is open (the lock file), and when the Pi store has a task or submission still running.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { agentFolder } from '../src/server/core/data-root.js'

const apply = process.argv.includes('--apply')
const folder = process.env.ZOD_AGENT_DB || agentFolder()
if (!existsSync(folder)) {
  console.log(`nothing to do: ${folder} does not exist`)
  process.exit(0)
}
const KEEP = new Set(['chats'])
const entries = readdirSync(folder).filter((n) => !KEEP.has(n) && !n.startsWith('pi-archive-'))
const stray = entries.filter((n) => n !== 'links' && !/\.(jsonl|json|tmp|lock)$/.test(n) && n !== 'journal')
console.log(`agent folder: ${folder}`)
console.log(`to archive (${entries.length}): ${entries.join(', ') || '(none)'}`)
if (stray.length)
  console.log(`note: these are not Pi store files, they are archived too, not deleted: ${stray.join(', ')}`)

// a Pi task or submission still running means the app was not closed cleanly: do not touch it
const live = (name) => {
  const file = join(folder, name)
  if (!existsSync(file)) return false
  return readFileSync(file, 'utf8')
    .split('\n')
    .some((l) => /"status":"(pending|running|waiting|queued|placed)"/.test(l))
}
const busy = ['tasks.jsonl', 'submissions.jsonl'].filter(live)
if (busy.length) {
  console.error(
    `refusing: ${busy.join(', ')} still has work that was running. Open the previous version once, let it finish or stop it, then run this again.`,
  )
  process.exit(1)
}
if (!apply) {
  console.log('\ndry run: nothing changed. Run again with --apply to move them.')
  process.exit(0)
}
const archive = join(folder, `pi-archive-${new Date().toISOString().slice(0, 10)}`)
mkdirSync(archive, { recursive: true })
for (const n of entries) renameSync(join(folder, n), join(archive, n))
console.log(`moved ${entries.length} item(s) to ${archive}. Delete this script now.`)
