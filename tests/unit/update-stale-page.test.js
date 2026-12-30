import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createUpdater } from '../../src/client/runtime/browser-hub/updates.js'

// A page whose own bundle is older than the live one must be told so. The running build is the one baked into the bundle, not whatever version.json says when the page loads.
const root = join(import.meta.dir, '..', '..')

describe('a stale page is offered the update', () => {
  test('the updater says available when the live build differs from the build the page runs', async () => {
    const live = { version: '4.1.12', build: '2026-12-30T16:09:24.333Z' }
    const u = createUpdater({
      fetchImpl: async () => new Response(JSON.stringify(live)),
      running: { version: '4.1.12', build: '2026-12-30T16:02:33.970Z' },
    })
    expect((await u.check()).state).toBe('available')
  })

  test('the page takes its running build from the bundle (BUILD_ID), and the build writes the same id to version.json', () => {
    const install = readFileSync(join(root, 'src/client/runtime/browser-hub/install.js'), 'utf8')
    expect(install).toMatch(/import\.meta\.env\?\.BUILD_ID \|\| v\.build/)
    const build = readFileSync(join(root, 'buildScripts/build.js'), 'utf8')
    expect(build).toMatch(/envDefines\(true, BUILD_ID\)/)
    expect(build).toMatch(/build: BUILD_ID/)
  })

  test('the service worker reads its patterns relative to where it lives (GitHub Pages serves under /zod-pwa/)', () => {
    const sw = readFileSync(join(root, 'src/client/assets/sw.js'), 'utf8')
    expect(sw).toMatch(/self\.registration\?\.scope/)
    expect(sw).toMatch(/KEEP\.some\(\(re\) => re\.test\(path\)\)/)
  })
})
