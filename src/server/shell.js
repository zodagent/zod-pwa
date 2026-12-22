// Zod Agent: the first code the installed app runs (electrobun.config.ts build.bun.entrypoint).
// It picks which app code to start: the newest verified content update on this computer (desktop/content.js), or the code that shipped with this
// installer (main.js) when there is none, it is not usable, or it did not start. The shell's own modules are handed over through
// globalThis, because downloaded content is built without them (see buildScripts/build-content.mjs).
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as electrobun from 'electrobun/bun'
import { defaultDataDir } from './core/data-root.js'
import { createLogger } from './core/logger.js'
import { contentStore } from './desktop/content.js'
import { acquireInstance } from './desktop/single-instance.js'

globalThis.__zodShell = electrobun
const log = createLogger('Shell')

// One Zod at a time, decided before anything else: a second start must not even count as a start of the content (desktop/single-instance.js)
const instance = process.env.ZOD_ALLOW_MULTI ? null : acquireInstance(defaultDataDir())
if (instance && !instance.first) {
  log.info('Zod is already running: bringing it forward')
  process.exit(0)
}
globalThis.__zodInstance = instance

const here = dirname(fileURLToPath(import.meta.url))
const shellVersion = (() => {
  try {
    const p = join(here, '..', 'views', 'mainview', 'version.json')
    return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')).version || '0.0.0' : '0.0.0'
  } catch {
    return '0.0.0'
  }
})()

const store = contentStore(join(defaultDataDir(), 'content'))
let picked = null
try {
  if (process.env.ZOD_NO_CONTENT !== '1') picked = store.choose(shellVersion)
} catch {
  picked = null
}
globalThis.__zodContent = picked && { ...picked, shellVersion, markBooted: () => store.markBooted() }
try {
  await import(picked ? picked.entry : './main.js')
} catch (e) {
  if (!picked) throw e
  // the downloaded code could not even load: run the shipped code now (the next start will skip the bad content after a second failure)
  log.error('content failed to load, using the shipped code', { error: String(e?.message || e) })
  globalThis.__zodContent = null
  await import('./main.js')
}
