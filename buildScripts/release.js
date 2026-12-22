// Zod Agent — local release publisher (no CI webhooks, closed-source safe).
//
// Source stays in the private repo; builds are published as a GitHub Release on
// the PUBLIC builds repo zodagent/zod-releases. Installed apps check that repo
// at launch (on the splash screen) and update themselves
// (src/server/desktop/updater.js).
//
// This is a desktop-only app: the UI is bundled INSIDE the native binary. What is
// published to the GitHub Release is what Electrobun's Updater (and a first
// install) needs, for THIS machine's OS/arch:
//   • version.json                          — { "version": "x.y.z" } (latest version number)
//   • stable-<os>-<arch>-update.json        — the build hash an installed app compares against
//   • stable-<os>-<arch>-ZodAgent.tar.zst   — the full build an installed app downloads to update
//   • the first-install download:
//       macOS   -> ZodAgent.dmg
//       Linux   -> stable-linux-x64-ZodAgent-Setup.tar.gz  (run `installer` inside)
//       Windows -> *ZodAgent-Setup.zip
// (The bare bundle folder is NOT published: its launcher is the installer stub, and
// putting it over an installed app breaks the app.)
//
// Usage:
//   bun run release         # check, build web (bundled into binary) + native for THIS computer, publish
//   bun run release --dry   # build, then print what would be published (no GitHub login needed)
//   flags: --allow-dirty (build uncommitted code: never for a real release), --skip-tests
// Run it on each system: Linux builds the Linux app, a Mac the Mac app, Windows the Windows app. All of them attach to the same
// release (tag v<version>) on zodagent/zod-releases, so installed apps on every system update from one place. See RELEASING.md.
//
// Auth: `gh` must be authed (gh auth login) or GH_TOKEN set, with write access
// to the builds repo. Target is zodagent/zod-releases, overridable with
// GH_REPO=owner/name (e.g. for a dry staging repo).

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildContent, hasKey } from './build-content.mjs'
import { buildFor } from './build-platform.mjs'
import { changelogOf } from './lib/changelog.js'
import { ROOT } from './lib/paths.js'
import {
  checkRepoAccess,
  checkSource,
  checkTools,
  install,
  platformSummary,
  runTests,
} from './lib/release-preflight.js'

const args = process.argv.slice(2)
const dryRun = args.includes('--dry')
// --content-only: no installers, only the content update (the same code for every system, built here): what to run after each push once the
// installed apps are out. A Linux release also publishes the content, so one machine is enough (--no-content turns that off).
const contentOnly = args.includes('--content-only')
const withContent = contentOnly || (process.platform === 'linux' && !args.includes('--no-content') && hasKey())
if (process.platform === 'linux' && !contentOnly && !withContent)
  console.log(
    '    note: no content-signing key on this machine, so no content update is published (the installers are)',
  )

const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'))
const version = pkg.version
const tag = `v${version}`

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { stdio: 'inherit', ...opts })
  if (r.status !== 0) throw new Error(`${cmd} ${cmdArgs.join(' ')} exited with ${r.status}`)
  return r
}

function repoName() {
  return (process.env.GH_REPO || 'zodagent/zod-releases').trim()
}

// ── 0) Before any build: tools, login, access, the same code as everyone, tests ──
// Each person runs this on their own system (Linux, Mac, Windows) and it adds that system's app to the one release for this version.
console.log(`==> Zod ${version} on ${process.platform}/${process.arch}`)
try {
  checkTools(pkg)
  if (!dryRun) checkRepoAccess(repoName())
  if (!args.includes('--allow-dirty')) checkSource()
  install()
  if (!args.includes('--skip-tests')) runTests()
} catch (e) {
  console.error(`\nCannot release yet: ${e.message}`)
  process.exit(1)
}

// ── The content update: its own rolling release ("content"), never the latest one, so the website's downloads and Electrobun's installer
// updates keep reading the versioned releases. Installed apps fetch zod-content.json from it (src/server/desktop/content-updater.js).
async function publishContent(repo) {
  const files = (await buildContent({ web: !contentOnly })).map((f) => join(ROOT, 'artifacts', f))
  console.log('==> content update', files.join(', '))
  if (dryRun) return
  const exists = spawnSync('gh', ['release', 'view', 'content', '--repo', repo]).status === 0
  if (exists) run('gh', ['release', 'upload', 'content', '--clobber', '--repo', repo, ...files])
  else
    run('gh', [
      'release',
      'create',
      'content',
      '--title',
      'Content updates',
      '--notes',
      'Rolling release read by installed apps. Not a download.',
      '--latest=false',
      '--repo',
      repo,
      ...files,
    ])
  console.log(`content ${version} published: every installed app picks it up on its next check`)
}

if (contentOnly) {
  rmSync(join(ROOT, 'artifacts'), { recursive: true, force: true })
  mkdirSync(join(ROOT, 'artifacts'), { recursive: true })
  await publishContent(repoName())
  process.exit(0)
}

// ── 1) Build the web bundle (also writes dist-desktop/version.json) ───────────
console.log('==> building web bundle')
run('bun', ['run', 'build'])

const dist = join(ROOT, 'dist-desktop')
const versionJson = join(dist, 'version.json')
if (!existsSync(versionJson)) {
  writeFileSync(versionJson, JSON.stringify({ version, build: new Date().toISOString() }, null, 2))
}
// Copy version.json into the artifacts dir (used by the auto-updater check).
const artifacts = join(ROOT, 'artifacts')
rmSync(artifacts, { recursive: true, force: true })
mkdirSync(artifacts, { recursive: true })
const versionAsset = join(artifacts, 'version.json')
cpSync(versionJson, versionAsset)

// ── 2) Build + package the native desktop app and its installer for THIS system ───
// Each system has its own script (buildScripts/platform/<system>.mjs); it leaves the update files Electrobun makes (stable-<os>-<arch>-*),
// the first-install files and the installer in artifacts/, and says which of them belong to the release.
const native = (await buildFor()).map((f) => join(artifacts, f))
if (!native.some((f) => /update.json$/.test(f)))
  throw new Error('the build produced no *-update.json: nothing an installed app could update from')

// ── 4) Collect release assets (built artifacts only) ─────────────────────────
const files = [versionAsset, ...native]
writeFileSync(versionAsset, JSON.stringify({ version, build: new Date().toISOString() }, null, 2))

const repo = repoName()
console.log(`==> publishing ${tag} -> ${repo}`)
for (const f of files) console.log('    ', f)

if (dryRun) {
  console.log('dry run — would publish the assets listed above.')
  process.exit(0)
}

const notes = changelogOf(version)
if (!notes)
  console.warn(
    `    note: CHANGELOG.md has no "## [${version}]" section, so the release has no notes. Add one and run this again.`,
  )

const exists = spawnSync('gh', ['release', 'view', tag, '--repo', repo]).status === 0
if (exists) {
  run('gh', ['release', 'upload', tag, '--clobber', '--repo', repo, ...files])
  if (notes) run('gh', ['release', 'edit', tag, '--repo', repo, '--notes', notes])
} else {
  const created = spawnSync(
    'gh',
    [
      'release',
      'create',
      tag,
      '--title',
      tag,
      ...(notes ? ['--notes', notes] : ['--generate-notes']),
      '--repo',
      repo,
      ...files,
    ],
    {
      stdio: 'inherit',
    },
  )
  // another OS runner may have created it a moment ago: attach to it instead
  if (created.status !== 0) run('gh', ['release', 'upload', tag, '--clobber', '--repo', repo, ...files])
}

console.log(`done -> https://github.com/${repo}/releases/tag/${tag}`)
if (withContent) await publishContent(repo)
console.log(`\nThis release now has:`)
for (const [label, ok] of platformSummary(repo, tag)) console.log(`   ${ok ? '[x]' : '[ ]'} ${label}`)
console.log('Each missing system is added when someone on that system runs `bun run release`.')
