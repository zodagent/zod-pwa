// Shared discovery of the built native app bundle. By default it matches a
// `.app` bundle (macOS); pass `matcher` to find other shapes (e.g. a Linux dir
// containing bin/launcher). Used by the sign and packaging scripts so the
// "find the bundle" logic lives in exactly one place.

import { existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const DEFAULT_ROOTS = ['dist-desktop', 'artifacts', 'build', '.']
const isAppBundle = (dir) => dir.endsWith('.app')

// Returns an absolute path to the app bundle.
//   appPathEnv — env var that, if set, overrides auto-discovery
//   roots      — directories to search (recursively)
//   matcher    — (absDir) => boolean, defaults to ".app" bundles
export function findAppBundle({ roots = DEFAULT_ROOTS, appPathEnv = 'APP_PATH', matcher = isAppBundle } = {}) {
  const explicit = process.env[appPathEnv]
  if (explicit) {
    if (!existsSync(explicit)) throw new Error(`${appPathEnv} not found: ${explicit}`)
    return explicit
  }
  for (const root of roots) {
    if (!existsSync(root)) continue
    const found = walk(root, matcher)
    if (found) return found
  }
  throw new Error(`Could not locate an app bundle. Set ${appPathEnv} or run the build first.`)
}

function walk(dir, matcher) {
  let entries = []
  try {
    entries = readdirSync(dir)
  } catch {
    return null
  }
  for (const e of entries) {
    const full = join(dir, e)
    let isDir = false
    try {
      isDir = statSync(full).isDirectory()
    } catch {
      continue
    }
    if (isDir && matcher(full)) return full
    if (isDir && e !== 'node_modules' && e !== '.git') {
      const r = walk(full, matcher)
      if (r) return r
    }
  }
  return null
}
