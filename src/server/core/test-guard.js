// ── A test may never touch the real application data ────────────────────────────────────────────────────────────────────────────────────────
// Every persistent location (the app database, the agent's durable storage, files, plugins) must be named by the test that uses it.
// A missing name is refused at the module that would have opened it; a name that resolves inside the real ~/.zodagent is refused too, even if the
// test runner inherited it from a shell or a stale server. There is no override: a test that needs real data is not a test.
import { homedir } from 'node:os'
import { join, resolve, sep } from 'node:path'

const isTest = () => process.env.NODE_ENV === 'test'
const REAL_DATA_DIR = () => resolve(process.env.ZOD_REAL_DATA_DIR || join(homedir(), '.zodagent'))

function inRealData(path) {
  const p = resolve(String(path || ''))
  const real = REAL_DATA_DIR()
  return p === real || p.startsWith(real + sep)
}

// `what` names the variable for the error; `path` is where the module would write. Returns path unchanged when it is safe.
function guardTestPath(what, path) {
  if (!isTest()) return path
  if (!path)
    throw new Error(
      'a test must set ' +
        what +
        ' to its own temporary location: refusing to use the real ' +
        join(REAL_DATA_DIR(), '…'),
    )
  if (inRealData(path))
    throw new Error(
      'a test must not use the real Zod data directory for ' +
        what +
        ': ' +
        resolve(path) +
        ' is inside ' +
        REAL_DATA_DIR(),
    )
  return path
}

// The same for a location that has a default: a test must name it, so a missing variable can never silently fall back to ~/.zodagent.
export function testPath(what, value, fallback) {
  if (isTest() && !value)
    throw new Error(`a test must set ${what} to its own temporary location: refusing to use the real ${fallback}`)
  return guardTestPath(what, value || fallback)
}
