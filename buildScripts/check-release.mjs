// The rules that keep the release flow honest (run by CI and by `bun run ship`). Each one is something that went wrong, or would, when
// a version was bumped by hand; see RELEASING.md for the system they protect.
//   1. CHANGELOG.md has a section for package.json's version (it is the release notes AND the in-app update card text)
//   2. electrobun.config.ts's version (the native shell) equals "contentShellMin" (the oldest shell the code runs on): both move only
//      together, in a --shell release; a content release never touches either
//   3. contentShellMin is not newer than the version
//   4. the content key file carries a 32-byte (64 hex) sealed archive key and a public key
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './lib/paths.js'

const read = (f) => readFileSync(join(ROOT, f), 'utf8')
const pkg = JSON.parse(read('package.json'))
const shellVersion = (read('electrobun.config.ts').match(/version:\s*'([^']+)'/) || [])[1]
const cmp = (a, b) => {
  const [x, y] = [a, b].map((v) => String(v).split('.').map(Number))
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1
  return 0
}
const problems = []
if (!new RegExp(`^## \\[${String(pkg.version).replace(/\./g, '\\.')}\\]`, 'm').test(read('CHANGELOG.md')))
  problems.push(`CHANGELOG.md has no "## [${pkg.version}]" section (bun run ship writes it from your summary)`)
if (shellVersion !== pkg.contentShellMin)
  problems.push(
    `electrobun.config.ts version (${shellVersion}) must equal package.json contentShellMin (${pkg.contentShellMin}): they change together, only in a --shell release`,
  )
if (cmp(pkg.contentShellMin, pkg.version) > 0)
  problems.push(`contentShellMin ${pkg.contentShellMin} is newer than the version ${pkg.version}`)
const key = read('src/server/desktop/content-key.js')
if (!/CONTENT_SEAL = `[0-9a-f]{64}`/.test(key) || !/BEGIN PUBLIC KEY/.test(key))
  problems.push('src/server/desktop/content-key.js needs the public key and a 64-hex sealed archive key')

if (problems.length) {
  for (const p of problems) console.error(`release check: ${p}`)
  process.exit(1)
}
console.log(`release check ok: ${pkg.version} (shell ${shellVersion}, content needs shell >= ${pkg.contentShellMin})`)
