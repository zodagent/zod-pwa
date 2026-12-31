// One command to release the app: the next version, the changelog, every check, the commit, the push (which publishes the site) and the
// GitHub release. GitHub is reached with the login of the `gh` CLI (gh auth login).
//   bun run release                 a patch release (4.3.0 -> 4.3.1); or: bun run release minor | major | 4.5.0
//   bun run release:all [level]     the daemon first (../zod-daemon, or ZOD_DAEMON_DIR), then the app
//   --dry-run                       say what it would do, and do nothing
// Commit your work first. A version that is already ahead of the published one is released as it is. Nothing leaves this computer until every check has passed;
// after a failure, fix it and run the same command again.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { findChrome } from './lib/chrome.mjs'
import { ROOT } from './lib/paths.js'
import { LEVELS, newer, nextVersion, sectionOf, withSection } from './lib/release-plan.js'

const args = process.argv.slice(2)
const dry = args.includes('--dry-run')
const all = args.includes('--with-daemon')
const want = args.find((a) => !a.startsWith('--')) || 'patch'
const daemon = resolve(process.env.ZOD_DAEMON_DIR || join(ROOT, '..', 'zod-daemon'))
const PKG = join(ROOT, 'package.json')
const LOG = join(ROOT, 'CHANGELOG.md')

const stop = (why) => {
  console.error(`release: ${why}`)
  process.exit(1)
}
const git = (...a) => {
  const r = spawnSync('git', a, { cwd: ROOT, encoding: 'utf8' })
  if (r.status !== 0) stop(`git ${a[0]} failed: ${(r.stderr || '').trim()}`)
  return r.stdout.trim()
}
/** Runs a command with its output on the screen; false when it failed. */
const run = (cmd, a, cwd = ROOT) => {
  console.log(`\n> ${[cmd, ...a].join(' ')}`)
  return spawnSync(cmd, a, { cwd, stdio: 'inherit' }).status === 0
}
process.on('SIGINT', () => {}) // Ctrl+C ends the step that runs; the files are then put back below, as after any failure

/* ---------- may it be released? ---------- */
if (all && !LEVELS.includes(want))
  stop('with the daemon, give patch, minor or major (the two have versions of their own)')
if (git('status', '--porcelain')) stop('commit your changes first')
git('fetch', '--quiet', '--tags', 'origin', 'main')
if (spawnSync('gh', ['auth', 'status']).status !== 0)
  stop('log in to GitHub first: gh auth login (the gh CLI: https://cli.github.com)')
if (git('rev-list', '--count', 'HEAD..origin/main') !== '0')
  stop('GitHub has commits you do not: run `git pull --rebase` first')
if (all && !existsSync(join(daemon, 'release.sh'))) stop(`no daemon repository at ${daemon} (set ZOD_DAEMON_DIR)`)

/* ---------- which version? ---------- */
const now = JSON.parse(readFileSync(PKG, 'utf8')).version
const live = JSON.parse(git('show', 'origin/main:package.json')).version
const prepared = newer(now, live)
// what is new counts from the last release's tag, or, for a version from before the tags, from the commit that set it
const since = git('tag', '--list', `v${now}`) || git('log', '-1', '--format=%H', '-G"version":', '--', 'package.json')
const subjects = git('log', '--reverse', '--format=%s', `${since}..HEAD`).split('\n').filter(Boolean)
const nothing = !prepared && !subjects.length
let version = now
try {
  if (!prepared) version = nextVersion(now, want)
} catch (e) {
  stop(e.message)
}
const tag = `v${version}`
if (nothing) console.log(`app: nothing new since ${now}`)
else {
  if (git('ls-remote', '--tags', 'origin', `refs/tags/${tag}`)) stop(`${tag} is already on GitHub`)
  console.log(`app: ${live} -> ${version}${prepared ? ' (already prepared)' : ''}`)
  for (const s of subjects) console.log(`  - ${s}`)
}
if (all && !run('./release.sh', ['--check', want], daemon)) stop('the daemon cannot be released yet (see above)')
if (dry || (nothing && !all)) process.exit(0)

/* ---------- the version, the checks, the commit ---------- */
if (!nothing) {
  const before = [PKG, LOG].map((f) => [f, readFileSync(f, 'utf8')])
  const date = new Date().toLocaleDateString('sv') // the local day, as 2026-12-31
  writeFileSync(PKG, before[0][1].replace(`"version": "${now}"`, `"version": "${version}"`))
  writeFileSync(LOG, withSection(before[1][1], version, date, subjects))
  const steps = [
    ['install', '--frozen-lockfile'],
    ['run', 'check'],
    ['run', 'build'],
  ]
  if (findChrome()) steps.push(['run', 'check:boot'], ['run', 'check:screens'])
  else console.log('No Chrome here: the two browser checks are left to GitHub.')
  for (const s of steps) {
    if (run('bun', s)) continue
    for (const [f, text] of before) writeFileSync(f, text)
    stop(`"bun ${s.join(' ')}" failed. Nothing was committed or published.`)
  }
  if (git('status', '--porcelain')) {
    git('add', 'package.json', 'CHANGELOG.md')
    git('commit', '--quiet', '-m', `Release ${version}`)
  }
}

/* ---------- out it goes: the daemon first, because the app may need what is new in it ---------- */
if (all && !run('./release.sh', [want], daemon))
  stop('the daemon was not released, so the app was not published either. Fix it and run the same command again.')
if (nothing) process.exit(0)
git('tag', '-f', tag)
// gh signs the push in, whatever git itself is logged in as (an ssh address goes its own way)
const viaGh = ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
if (!run('git', [...viaGh, 'push', '--atomic', 'origin', 'HEAD:main', `refs/tags/${tag}`])) {
  git('tag', '-d', tag)
  stop('the push failed: the app was not published. Run the same command again.')
}
const notes = sectionOf(readFileSync(LOG, 'utf8'), version)
const made = [
  'release',
  'create',
  tag,
  '--repo',
  'zodagent/zod-pwa',
  '--verify-tag',
  '--latest',
  '--title',
  `Zod ${version}`,
  '--notes',
  notes,
]
if (!run('gh', made))
  console.error(
    `The app is published, but its GitHub release page was not made. Make it with: gh release create ${tag} --generate-notes`,
  )
console.log(`\nReleased ${version}. The site is live in a few minutes; see it build with: gh run watch`)
