// The boring host for Bun: a folder-of-files store, confined file access, and any OpenAI-compatible model.
// Everything here is replaceable; the ZOD object only sees `host.llm`, `host.store`,
// `host.capabilities` and `host.approve`.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import vm from 'node:vm'
import { routinesFrom, shippedDir } from '../server/core/routine-files.js'
import { fileStore } from './file-store.js'
import { createZod } from './index.js'

/**
 * Execution for a trusted standalone owner (a CLI, a local script): a fresh vm context that sees only `zod`.
 * This is NOT a security boundary (objects handed in can reach the host's Function), so it is not for a privileged process
 * or for code from people other than the owner. The app uses sandbox.js instead.
 */
export function localExec(timeout = 5000) {
  return {
    execute: (source, zod) => vm.runInNewContext(`(async () => { ${source}\n})()`, { zod }, { timeout }),
    compile: (source, zod) => vm.runInNewContext(`(${source}\n)`, { zod }, { timeout }),
  }
}

export { fileStore }

// Files, confined to one folder. Writing asks first.
export function fileCapabilities(root, approve) {
  const base = resolve(root)
  const inside = (p) => {
    const full = resolve(base, p)
    const rel = relative(base, full)
    if (rel.startsWith('..') || resolve(rel) === rel) throw new Error(`${p} is outside ${base}`)
    return full
  }
  return {
    read: (p) => readFileSync(inside(p), 'utf8'),
    list: (p = '.') => readdirSync(inside(p)),
    async write(p, content) {
      if ((await approve?.(`files.write ${p}`)) !== true) throw new Error(`writing ${p} was not approved`)
      mkdirSync(dirname(inside(p)), { recursive: true })
      writeFileSync(inside(p), content)
      return { ok: true, path: p }
    },
  }
}

/** A ready ZOD object on this computer: durable in files, files confined to `root`. */
export async function createLocalZod({ dir, root = dir, approve = () => false, extra = {} }) {
  const store = fileStore(resolve(dir, 'zod'))
  const zod = createZod({
    ...localExec(),
    store,
    approve,
    routines: () => routinesFrom(shippedDir(), resolve(root, 'routines')),
    capabilities: { files: fileCapabilities(root, approve), ...extra },
  })
  await zod.load()
  return zod
}
