// What every platform's build script shares: where things are, how to run a program, and which CPU this is.
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from '../lib/paths.js'

export { ROOT }
export const ARTIFACTS = join(ROOT, 'artifacts')
export const CACHE = join(ROOT, '.build-cache')
export const pkg = () => JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf-8'))
export const version = () => pkg().version
/** The CPU this build is for, in the words Electrobun uses in file names. */
export const arch = () => (process.arch === 'arm64' ? 'arm64' : 'x64')
export const ensureArtifacts = () => mkdirSync(ARTIFACTS, { recursive: true })

/** Run a program with its output shown; a failure stops the build with its name. */
export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: 'inherit', ...opts })
  if (r.error) throw new Error(`${cmd}: ${r.error.message}`)
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited with ${r.status}`)
}

/** Is a program on the PATH? */
export function has(cmd) {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { encoding: 'utf8' })
  return r.status === 0
}

/** The web app, bundled for the desktop shell (dist-desktop), then Electrobun's native build for this system and CPU. */
export function buildApp() {
  run('bun', ['run', 'build'])
  run('bunx', ['electrobun', 'build', '--env=stable'])
}
