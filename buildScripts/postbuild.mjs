// Combined post-build hook (referenced by electrobun.config.ts scripts.postBuild).
// Runs cross-platform icon fixups after `bunx electrobun build`, then syncs the
// built SPA into every `views://mainview` resolution target.
import { spawnSync } from 'node:child_process'
import { buildWorkers } from './lib/build-workers.mjs'
import { syncViews } from './lib/sync-views.mjs'

// Windows/Linux icon fixups (buildScripts/icons.mjs branches on platform).
const icons = spawnSync(process.execPath, ['buildScripts/icons.mjs'], { stdio: 'inherit' })
if (icons.status !== 0) console.warn('[postbuild] icon step exited', icons.status)

// Ensure the built SPA is synced into every `views://mainview` resolution
// target (built bundle + dev flat-files). This is the permanent fix for
// "File not found: mainview/index.html".
syncViews()

// Bundle the Bun worker-thread entrypoints (chat-worker.js)
// next to every built bun/index.js — electrobun's own build step doesn't know
// about them since they're loaded via a runtime `new Worker(new URL(...))`,
// not a static import. See build-workers.mjs for the full story.
await buildWorkers()
