// Bundles the Bun worker-thread entrypoints (spawned at runtime via
// `new Worker(new URL("./x.js", import.meta.url))` in src/server/hub/local-hub.js)
// and copies them next to every built bun/index.js.
//
// electrobun's own build step only runs `Bun.build` on the single
// `build.bun.entrypoint` (main.js -> bun/index.js) — it has no idea these
// worker files exist, since `new URL("../chat/chat-worker.js", import.meta.url)` is
// a runtime path, not a static import Bun's bundler can follow. Without this
// step the worker files (and their own local imports, e.g. session-engine.js)
// never make it into the app bundle, so spawning a chat or background-agent
// worker fails at runtime with "ModuleNotFound resolving .../bun/chat-worker.js".

import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { build as bunBuild } from 'bun'
import { findAppDirs } from './find-app-dirs.mjs'
import { ROOT } from './paths.js'

// programs Zod starts next to its own: the chat worker thread and the script worker (vaults are folders in the one server now)
export const WORKERS = ['chat/chat-worker.js', 'capability/script-worker.js']

export async function buildWorkers() {
  const outdir = join(ROOT, '.build-cache', 'bun-workers')
  mkdirSync(outdir, { recursive: true })

  const res = await bunBuild({
    entrypoints: WORKERS.map((w) => join(ROOT, 'src/server', w)),
    outdir,
    naming: '[name].js',
    target: 'bun',
  })
  if (res.logs.some((l) => l.level === 'error')) {
    throw new Error(res.logs.map((l) => l.message).join('\n'))
  }

  const targets = findAppDirs().map((d) => join(d, 'bun'))
  // a build that bundled the workers into nothing is a broken app: fail loudly instead of shipping it
  if (!targets.length)
    throw new Error('build-workers: no build/*/*/Resources/app folder found to put the worker files in')
  for (const dir of targets) {
    if (!existsSync(dir)) continue
    for (const w of WORKERS) cpSync(join(outdir, basename(w)), join(dir, basename(w)))
  }
  console.log(`[build-workers] bundled ${WORKERS.join(', ')} -> ${targets.length} bun/ dir(s)`)
}
