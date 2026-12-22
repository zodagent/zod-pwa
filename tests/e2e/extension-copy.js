// A copy of the extension for a test Chrome that finds only the hub the test started. The real extension looks at the standard ports (8790-8799 for the
// Zod app, 8780-8789 for agent bridges) and at its default address (the app's own): a test Chrome must never pair with the app or the bridge that
// happen to run on the person's computer.
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** @param {string} dest where the copy goes; @param {{ version?: string }} [o] version: what the copy says it is */
export function isolatedExtension(dest, { version } = {}) {
  cpSync(resolve(import.meta.dir, '../../extension/chrome'), dest, { recursive: true })
  const shared = join(dest, 'shared.js')
  const text = readFileSync(shared, 'utf8')
  const next = text.replace(
    /export const PORTS = \[[\s\S]*?\n\]\n/,
    'export const PORTS = [] // the test finds only the hub it started\n',
  )
  if (next === text) throw new Error("the extension's port list was not found: update tests/e2e/extension-copy.js")
  // and its default address is the app's own port: until the test sets the address, the copy would pair with the app on this computer
  const last = next.replace(
    /export const DEFAULT_ADDRESS = '[^']*'/,
    "export const DEFAULT_ADDRESS = 'http://127.0.0.1:1'",
  )
  if (last === next)
    throw new Error("the extension's default address was not found: update tests/e2e/extension-copy.js")
  writeFileSync(shared, last)
  if (version) {
    const manifest = join(dest, 'manifest.json')
    const m = JSON.parse(readFileSync(manifest, 'utf8'))
    m.version = version
    writeFileSync(manifest, JSON.stringify(m))
  }
  return dest
}
