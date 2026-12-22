// push-all — stage, commit, and push the app repo in one step.
//
//   bun run push:all "your commit message"
//
// Stages all changes, commits (only if there's something to commit), rebases on
// the remote branch, and pushes it plus any tags.
import { spawnSync } from 'node:child_process'
import { ROOT } from './lib/paths.js'

const msg = process.argv[2] || `chore: wip (${new Date().toISOString()})`

const repos = [ROOT]

function sh(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit' })
  return r.status ?? 0
}

function currentBranch(cwd) {
  return (
    spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, stdio: ['ignore', 'pipe', 'ignore'] })
      .stdout?.toString()
      .trim() || 'main'
  )
}

for (const repo of repos) {
  console.log(`\n=== zodagent ===`)

  sh('git', ['add', '-A'], repo)

  // Only commit if the index actually has changes.
  if (spawnSync('git', ['diff', '--cached', '--quiet'], { cwd: repo }).status === 0) {
    console.log('nothing to commit — skipping commit')
  } else {
    sh('git', ['commit', '-m', msg], repo)
  }

  const branch = currentBranch(repo)
  // Integrate remote changes first so the push isn't rejected when the remote
  // is ahead. Abort and skip if the rebase hits a conflict.
  if (sh('git', ['pull', '--rebase', 'origin', branch], repo) !== 0) {
    sh('git', ['rebase', '--abort'], repo)
    console.warn(`[push:all] pull --rebase failed — resolve conflicts manually, skipping push.`)
    continue
  }
  // Push the current branch; fall back to setting upstream on first push.
  if (sh('git', ['push', 'origin', branch], repo) !== 0) {
    sh('git', ['push', '-u', 'origin', branch], repo)
  }
  // Release tags (v2.6.0) start a full release build on GitHub (.github/workflows/release.yml), so only `bun run ship --shell` pushes those;
  // the other tags (archive/*) are pushed as before. A stray local v* tag used to start an unplanned release here.
  const tags = (spawnSync('git', ['tag', '-l'], { cwd: repo, encoding: 'utf8' }).stdout || '')
    .split('\n')
    .filter((t) => t && !/^v\d/.test(t))
  if (tags.length) sh('git', ['push', 'origin', ...tags.map((t) => `refs/tags/${t}`)], repo)
}

console.log('\npush:all complete.')
