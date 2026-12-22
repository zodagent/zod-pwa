// ONE command from "the change is done" to "every installed app has it":
//
//   bun run ship patch "what changed, in a sentence"            a content update (no installer; the usual case)
//   bun run ship minor "..." --shell                            a full release: the native shell (Linux from here, then `bun run release` on a Mac and on Windows)
//   flags: --dry (show everything, change nothing)  --quick (skip the test suite; the checks still run)
//          --status (which systems the current version's release has) --build-shell (on a Mac or a Windows computer: bring in the pushed version and add this system's app to its release; Linux builds its own the same way)
//          --publish-only (the version is already committed: push it and publish it, nothing else; for a run that stopped after the commit)
//          [patch|minor|major|x.y.z] picks the next version (default patch); the summary becomes the CHANGELOG entry
//
// What it does, in order (it stops at the first problem, before anything is changed or published):
//   1. checks: Biome, file-size, leak/security and type ratchets, release rules, the web build, the content bundle, the unit tests
//   2. bumps package.json (and, for --shell, electrobun.config.ts and "contentShellMin": the oldest shell this code runs on)
//   3. writes the CHANGELOG section (it is the release notes AND the text on the in-app update card)
//   4. commits everything with a detailed message (what changed, the files, how it ships), brings in what GitHub has (a merge: this history has merges, a rebase would replay them) and pushes
//   5. content: builds the signed, encrypted archive and publishes it to the rolling "content" release; installed apps update on their own
//      shell:   publishes Linux and the content from this machine; the Mac and Windows apps are built on those computers (`bun run release`).
//               Nothing is built on GitHub: the free plan has a small monthly allowance of Actions minutes
//   6. checks that what apps will download really is the new version (GitHub's cache can take a few minutes)
// See RELEASING.md for the why.
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './lib/paths.js'
import { platformSummary } from './lib/release-preflight.js'

const today = () => new Date().toISOString().slice(0, 10)

/** The next version: patch | minor | major, or an explicit x.y.z. */
export function bump(version, kind = 'patch') {
  if (/^\d+\.\d+\.\d+$/.test(kind)) return kind
  const [a, b, c] = String(version)
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
  if (kind === 'major') return `${a + 1}.0.0`
  if (kind === 'minor') return `${a}.${b + 1}.0`
  if (kind === 'patch') return `${a}.${b}.${c + 1}`
  throw new Error(`"${kind}" is not patch, minor, major or a version like 2.7.0`)
}

/** Bullets from a summary: one per line (or per " | "), the first one bold. */
export const bullets = (summary) =>
  String(summary || '')
    .split(/\n| \| /)
    .map((l) => l.replace(/^[-*]\s*/, '').trim())
    .filter(Boolean)
    .map((l, i) => (i === 0 && !l.startsWith('**') ? `- ${l}` : `- ${l}`))

/** The changelog with a section for `version`, or null when it already has one. */
export function addChangelog(md, version, summary, date = today()) {
  if (new RegExp(`^## \\[${version.replace(/\./g, '\\.')}\\]`, 'm').test(md)) return null
  const lines = bullets(summary)
  if (!lines.length)
    throw new Error(
      `CHANGELOG.md has no "## [${version}]" section: give a summary, e.g. bun run ship patch "what changed"`,
    )
  const head = '# Changelog\n\n'
  const body = `## [${version}] — ${date}\n\n${lines.join('\n')}\n\n`
  return md.startsWith(head) ? head + body + md.slice(head.length) : head + body + md
}

/** The commit message: one clear line, then what changed, which files, and how it ships. */
export function commitMessage({ version, shell, notes, stat, checks, trailer }) {
  const first = (notes.split('\n')[0] || '').replace(/^[-*]\s*/, '').replace(/\*\*/g, '')
  const ships = shell
    ? [
        `- Full release: the native shell changed. Linux and the content update are published from the release machine; the Mac and Windows apps are built on those computers with \`bun run release\` (nothing is built on GitHub: free plan).`,
        '- Installed apps take the full installer update (the native shell changed).',
      ]
    : [
        '- Content update only: no installer and no new native shell. `bun run content:release` builds the signed, encrypted archive and publishes it to the rolling "content" release on zodagent/zod-releases.',
        `- Installed apps (Windows, macOS, Linux) find ${version} within 30 minutes, verify the signature and hash, and restart into it by themselves once no chat or routine is running (the update card shows "Installing the update" first).`,
      ]
  return [
    `${version}: ${first}${shell ? ' (full release)' : ''}`,
    '',
    'WHAT CHANGED (the CHANGELOG entry, also the update card text)',
    notes,
    '',
    'FILES',
    stat.trim() || '(version and changelog only)',
    '',
    'HOW IT SHIPS',
    ...ships,
    '',
    'CHECKED BEFORE COMMITTING',
    ...checks.map((c) => `- ${c}`),
    ...(trailer ? ['', trailer] : []),
  ].join('\n')
}

function run(cmd, args, { quiet = false } = {}) {
  const r = spawnSync(cmd, args, {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
    stdio: quiet ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'],
  })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed${quiet ? `:\n${r.stderr || r.stdout}` : ''}`)
  return (r.stdout || '').trim()
}

const step = (m) => console.log(`\n==> ${m}`)

const CHECKS = [
  ['Biome (lint and format)', 'bunx', ['biome', 'ci', '--diagnostic-level=error', '--colors=off']],
  ['file-size ratchet', 'bun', ['run', 'check:size']],
  ['leak and security ratchet', 'bun', ['run', 'check:safety']],
  ['type-check ratchet', 'bun', ['run', 'check:types']],
  ['release rules (changelog, versions, content key)', 'bun', ['run', 'check:release']],
  ['web build', 'bun', ['run', 'build']],
  ['content bundle builds', 'bun', ['run', 'content:check']],
]

/** Run every check; the names of the ones that passed. A failing check stops the whole thing before anything is changed. */
function runChecks({ quick, skip }) {
  if (skip) return []
  step('checks')
  const done = []
  for (const [label, cmd, args] of [...CHECKS, ...(quick ? [] : [['unit tests', 'bun', ['test', 'tests/unit']]])]) {
    run(cmd, args, { quiet: true })
    done.push(label)
    console.log(`    ok  ${label}`)
  }
  return done
}

/** The files to write for this version: [path, new text]. */
function versionEdits({ next, shell, newMd }) {
  const pkgPath = join(ROOT, 'package.json')
  let pkg = readFileSync(pkgPath, 'utf8').replace(/"version": "[^"]+"/, `"version": "${next}"`)
  const edits = []
  if (shell) {
    pkg = pkg.replace(/"contentShellMin": "[^"]+"/, `"contentShellMin": "${next}"`)
    const cfg = join(ROOT, 'electrobun.config.ts')
    edits.push([cfg, readFileSync(cfg, 'utf8').replace(/version: '[^']+'/, `version: '${next}'`)])
  }
  edits.push([pkgPath, pkg])
  if (newMd) edits.push([join(ROOT, 'CHANGELOG.md'), newMd])
  return edits
}

/**
 * Bring in what GitHub's main has that this checkout lacks. Nothing to do when GitHub's main is already inside this one (the usual case:
 * a push then just adds commits). Otherwise a merge, never a rebase: this history holds merges, and a rebase would replay every commit of
 * every merged branch and conflict on work that was settled long ago. A conflict stops here with the merge undone, before anything is published.
 * `git` is run(): (args) => output.
 */
export function syncWithOrigin(git) {
  git(['fetch', 'origin', 'main'])
  let inside = true
  try {
    git(['merge-base', '--is-ancestor', 'origin/main', 'HEAD'])
  } catch {
    inside = false
  }
  if (inside) return 'up to date'
  try {
    git(['merge', '--no-edit', 'origin/main'])
  } catch {
    try {
      git(['merge', '--abort'])
    } catch {}
    throw new Error(
      'GitHub has changes that conflict with this checkout: merge origin/main by hand, then run ship again',
    )
  }
  return 'merged'
}

/** Commit (when there is something to commit), bring in GitHub's main, push, then publish (nothing is tagged or built on GitHub). */
function publish({ shell, message, commit = true }) {
  step('commit and push')
  if (commit) {
    run('git', ['add', '-A'])
    run('git', ['commit', '-m', message()])
  }
  syncWithOrigin((args) => run('git', args))
  run('git', ['push', 'origin', 'main'])
  step(shell ? 'Linux release (and the content update) from this machine' : 'content update')
  run('bun', ['run', 'buildScripts/release.js', ...(shell ? [] : ['--content-only']), '--skip-tests'])
}

/** Wait until GitHub serves the new content manifest (its cache can take a few minutes). */
async function confirmPublished(next) {
  step('checking what apps will download')
  const url = 'https://github.com/zodagent/zod-releases/releases/download/content/zod-content.json'
  let seen = ''
  for (let i = 0; i < 24 && seen !== next; i++) {
    try {
      seen = (await (await fetch(`${url}?t=${Date.now()}`, { redirect: 'follow' })).json()).version
    } catch {}
    if (seen !== next) await new Promise((r) => setTimeout(r, 15000))
  }
  const ok = seen === next
  console.log(
    ok
      ? `    ok  apps will find ${next}`
      : `    GitHub still serves ${seen || 'nothing'}: its cache can take a few minutes; apps pick ${next} up on a later check`,
  )
}

async function main() {
  const argv = process.argv.slice(2)
  const flag = (f) => argv.includes(f)
  const [kind = 'patch', summary = ''] = argv.filter((a) => !a.startsWith('--'))
  const shell = flag('--shell')
  const current = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version
  const next = bump(current, kind)
  const repo = (process.env.GH_REPO || 'zodagent/zod-releases').trim()
  if (flag('--status') || flag('--build-shell')) {
    // every system is built on a computer of that system; this is the one command for each of them (nothing is bumped, committed or content-signed here)
    if (flag('--build-shell')) {
      step(`building this computer's app for ${current}`)
      syncWithOrigin((args) => run('git', args))
      run('bun', ['run', 'buildScripts/release.js', '--skip-tests'])
    }
    step(`release v${current} on ${repo}`)
    for (const [label, ok] of platformSummary(repo, `v${current}`)) console.log(`   ${ok ? '[x]' : '[ ]'} ${label}`)
    return
  }
  if (flag('--publish-only')) {
    // the version in package.json was committed by an earlier run that stopped before it finished: push it and publish it
    if (run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { quiet: true }) !== 'main')
      throw new Error('ship from the main branch')
    if (run('git', ['status', '--porcelain'], { quiet: true }))
      throw new Error('--publish-only needs a clean checkout: commit or stash first')
    step(`publishing ${current}${shell ? ' (full release)' : ' (content update)'}`)
    publish({ shell, commit: false })
    await confirmPublished(current)
    console.log(`\nshipped ${current}`)
    return
  }

  step(
    `${shell ? 'full release' : 'content update'}: ${current} -> ${next}${flag('--dry') ? ' (dry run: nothing is changed)' : ''}`,
  )
  if (run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { quiet: true }) !== 'main')
    throw new Error('ship from the main branch')
  const newMd = addChangelog(readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8'), next, summary) // throws now, before the slow checks, if there is nothing to say
  const checks = runChecks({ quick: flag('--quick'), skip: flag('--skip-checks') })
  const edits = versionEdits({ next, shell, newMd })
  const trailer = process.env.ZOD_COAUTHOR ? `Co-Authored-By: ${process.env.ZOD_COAUTHOR}` : ''
  const message = () =>
    commitMessage({
      version: next,
      shell,
      notes: (newMd ? bullets(summary) : []).join('\n') || `- release ${next} (notes are in CHANGELOG.md)`,
      stat: run('git', ['diff', '--cached', '--stat'], { quiet: true }),
      checks,
      trailer,
    })

  if (flag('--dry')) {
    console.log(`\nwould write: ${edits.map(([p]) => p.replace(`${ROOT}/`, '')).join(', ')}`)
    console.log(
      `\n--- commit message ---\n${commitMessage({ version: next, shell, notes: bullets(summary).join('\n') || '(from CHANGELOG)', stat: run('git', ['diff', '--stat'], { quiet: true }), checks, trailer })}`,
    )
    return
  }
  for (const [p, text] of edits) writeFileSync(p, text)
  publish({ shell, message })
  await confirmPublished(next)
  if (shell)
    console.log(
      '    Windows and macOS: watch `gh run list --workflow release --repo zodagent/zodagent` (about 7 minutes)',
    )
  console.log(`\nshipped ${next}`)
}

if (import.meta.main) {
  main().catch((e) => {
    console.error(`\nship stopped: ${e.message}`)
    process.exit(1)
  })
}
