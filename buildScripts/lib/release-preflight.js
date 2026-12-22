// Checks run before `bun run release` builds anything, so a missing tool or login stops it in seconds with one plain instruction,
// not after a twenty-minute build. Each function returns nothing and throws an Error whose message says what to do.
import { spawnSync } from 'node:child_process'

const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf-8', ...opts })
const has = (cmd) => !sh(cmd, ['--version']).error

export function checkTools(pkg) {
  const want = String(pkg.packageManager || '').replace(/^bun@/, '')
  const got = process.versions.bun
  if (want && got && got !== want)
    console.warn(`    note: this repo is built with bun ${want}; you have ${got}. (bun upgrade --version ${want})`)
  if (!has('git')) throw new Error('git is not installed. Install it from https://git-scm.com and run this again.')
  if (!has('gh'))
    throw new Error(
      'the GitHub CLI (gh) is not installed. Install it from https://cli.github.com, run `gh auth login`, then run this again.',
    )
  const auth = sh('gh', ['auth', 'status'])
  if (auth.status !== 0)
    throw new Error('you are not logged in to GitHub. Run `gh auth login` (choose GitHub.com), then run this again.')
}

export function checkRepoAccess(repo) {
  const r = sh('gh', ['api', `repos/${repo}`, '--jq', '.permissions.push'])
  if (r.status !== 0 || r.stdout.trim() !== 'true')
    throw new Error(
      `your GitHub account cannot publish to ${repo}. Ask the team lead to add you to the zodagent organisation with write access to that repository.`,
    )
}

// Everyone has to build the same code, or the Linux, Mac and Windows apps of one version would differ. So the checkout must be
// committed and already on GitHub.
export function checkSource() {
  const dirty = sh('git', ['status', '--porcelain']).stdout.trim()
  if (dirty)
    throw new Error(
      `you have uncommitted changes:\n${dirty
        .split('\n')
        .slice(0, 8)
        .map((l) => `      ${l}`)
        .join(
          '\n',
        )}\n    Commit or stash them (or add --allow-dirty to build anyway; never do that for a real release).`,
    )
  sh('git', ['fetch', '--quiet'])
  const unpushed = sh('git', ['log', '@{u}..HEAD', '--oneline'])
  if (unpushed.status === 0 && unpushed.stdout.trim())
    throw new Error(
      'this checkout has commits that are not on GitHub yet. Push them first (git push), so everyone builds the same code.',
    )
  const behind = sh('git', ['log', 'HEAD..@{u}', '--oneline'])
  if (behind.status === 0 && behind.stdout.trim())
    throw new Error('GitHub has newer commits than this checkout. Run `git pull`, then run this again.')
}

export function install() {
  const r = spawnSync('bun', ['install', '--frozen-lockfile'], { stdio: 'inherit' })
  if (r.status !== 0) throw new Error('bun install failed (see above).')
}

export function runTests() {
  const r = spawnSync('bun', ['run', 'test:unit'], { stdio: 'inherit' })
  if (r.status !== 0)
    throw new Error('the unit tests failed, so nothing was built or published. Fix them first (or --skip-tests).')
}

// Which systems the release on GitHub now has, from the files attached to it
export function platformSummary(repo, tag) {
  const r = sh('gh', ['release', 'view', tag, '--repo', repo, '--json', 'assets', '--jq', '.assets[].name'])
  if (r.status !== 0) return []
  const names = r.stdout.split('\n').filter(Boolean)
  const found = []
  for (const [label, re] of [
    ['Linux x64', /^stable-linux-x64-.*update\.json$/],
    ['macOS Apple Silicon', /^stable-macos-arm64-.*update\.json$/],
    ['macOS Intel', /^stable-macos-x64-.*update\.json$/],
    ['Windows x64', /^stable-win-x64-.*update\.json$/],
  ])
    found.push([label, names.some((n) => re.test(n))])
  return found
}
