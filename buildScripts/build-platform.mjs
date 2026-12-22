// One entry for "build the app and its installer for a system":   bun run buildScripts/build-platform.mjs [win|mac|linux]
// With no argument it builds for the system it runs on. Each system's steps live in buildScripts/platform/<system>.mjs, so a change for
// one system cannot touch another's build. `bun run release` uses the same files.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { ARTIFACTS } from './platform/common.mjs'

const NAMES = { win32: 'win', darwin: 'mac', linux: 'linux' }
export const platformName = (p = process.platform) => NAMES[p]

export async function buildFor(name = platformName()) {
  if (!['win', 'mac', 'linux'].includes(name)) throw new Error(`unknown system "${name}": use win, mac or linux`)
  if (name !== platformName())
    throw new Error(`the ${name} app has to be built on a ${name} computer (this is ${process.platform})`)
  const mod = await import(`./platform/${name}.mjs`)
  await mod.build()
  return mod.assets()
}

if (import.meta.main) {
  rmSync(join(ARTIFACTS), { recursive: true, force: true })
  const files = await buildFor(process.argv[2])
  console.log('built:', files.join(', '))
}
