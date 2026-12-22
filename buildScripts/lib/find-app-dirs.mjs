// Every built `<build>/<env>/<app>/Resources/app` directory, found in plain Node so it works on Windows, macOS and Linux.
// (The previous `find ... -path` shell-out does not exist on Windows: there `find` is a different program, so the SPA and the
// worker bundles never reached the Windows app.)
import { existsSync, readdirSync, statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { ROOT } from './paths.js'

const MAX_DEPTH = 6
const SKIP = new Set(['node_modules', '.git'])

function subdirs(dir) {
  try {
    return readdirSync(dir)
      .filter((name) => !SKIP.has(name))
      .map((name) => join(dir, name))
      .filter((p) => statSync(p).isDirectory())
  } catch {
    return []
  }
}

function walk(dir, depth, found) {
  if (depth > MAX_DEPTH) return
  for (const full of subdirs(dir)) {
    if (basename(full) === 'app' && basename(dir) === 'Resources') found.push(full)
    else walk(full, depth + 1, found)
  }
}

export function findAppDirs(base = join(ROOT, 'build')) {
  const found = []
  if (existsSync(base)) walk(base, 0, found)
  return found
}
