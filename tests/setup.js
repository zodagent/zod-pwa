// Runs before every test file (bunfig.toml [test] preload): tests must never touch the real ~/.zodagent.
//
// One throwaway root per test process, and EVERY persistent location the server knows about is pointed inside it before any server module is
// imported. A location that is unset (or that a caller left pointing back into ~/.zodagent) gets the temp path, so a test that inherits the
// developer's shell environment — or an env var from a stale server — still cannot write to real data. The modules themselves refuse a test
// path inside ~/.zodagent as a second, fail-safe layer (src/server/core/test-guard.js).
import { mkdtempSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'

const real = resolve(process.env.ZOD_REAL_DATA_DIR || join(homedir(), '.zodagent'))
const root = mkdtempSync(join(tmpdir(), `zod-test-${process.pid}-`))
const inReal = (p) => p === real || p.startsWith(real + sep)

// keep a caller's own temp path (a test that needs to inspect it), replace anything unset or inside real data
function location(name, relative) {
  const given = String(process.env[name] || '').trim()
  if (given && !inReal(resolve(given))) return given
  const path = join(root, relative)
  process.env[name] = path
  return path
}

process.env.ZOD_REAL_DATA_DIR = real
process.env.ZOD_TEST_ROOT = root
// app storage
location('ZOD_AGENT_DB', 'agent')
location('ZOD_DATA_DIR', 'data')
// the person's own content
location('ZOD_LIBRARY_FILE', 'library.json')
location('ZOD_FILES_DIR', 'files')
location('ZOD_PLUGINS_DIR', 'plugins')
location('ZOD_CONNECTORS_DIR', 'connectors')
location('ZOD_COMMANDS_FILE', 'commands.json')
location('ZOD_SHOWN_FILE', 'shown-paths.json')
location('ZOD_TRUST_FILE', 'trust.json')
location('ZOD_WALLNAMES_FILE', 'wallpaper-names.json')
location('ZOD_WALLCACHE_DIR', 'wallpapers')
location('ZOD_BACKUPS_DIR', 'backups')
// ...and the plugins that come with Zod are registered, as the app does when it starts (their sections and words)
// the scripted-model tests call a tool directly: offer every tool. (The on-demand path, tool_search, is covered by tests/unit/agent/reach.test.js and the e2e agent suite.)
if (!process.env.ZOD_ON_DEMAND_TESTS) process.env.ZOD_EAGER_TOOLS = '1'
