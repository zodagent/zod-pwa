// Shared path helpers for all build tooling. ROOT is the repo root (one level
// up from buildScripts/lib/). Every script derives its own dist paths from here so the
// layout stays consistent across build/dev/preview.

import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
export const ROOT = resolve(HERE, '..', '..')
