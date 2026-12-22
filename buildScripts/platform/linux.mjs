// Linux (x64 and arm64: each is built on a machine of its own kind). Electrobun builds the app (Chromium bundled); the installer is a
// folder with install.sh and uninstall.sh beside the app, packed as a .tar.gz: unpack it and run ./install.sh (a window when zenity
// or kdialog is there, else questions in the terminal).
//
//   artifacts/stable-linux-<arch>-ZodAgent.tar.zst         what the updater downloads
//   artifacts/stable-linux-<arch>-ZodAgent-Setup.tar.gz    Electrobun's own first-install archive
//   artifacts/zod-agent-linux-<arch>-installer.tar.gz      the installer
import { cpSync, existsSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ARTIFACTS, arch, buildApp, ensureArtifacts, ROOT, run } from './common.mjs'

function findBundle() {
  const base = join(ROOT, 'build')
  for (const env of existsSync(base) ? readdirSync(base) : []) {
    if (!env.startsWith('stable')) continue
    for (const d of readdirSync(join(base, env))) {
      const p = join(base, env, d)
      if (statSync(p).isDirectory() && existsSync(join(p, 'Resources'))) return p
    }
  }
  throw new Error('no built bundle under build/stable-*: the Electrobun build did not finish')
}

export async function build() {
  ensureArtifacts()
  buildApp()
  const stage = join(ARTIFACTS, 'zod-agent-installer')
  rmSync(stage, { recursive: true, force: true })
  cpSync(findBundle(), stage, { recursive: true, verbatimSymlinks: true })
  for (const f of ['install.sh', 'uninstall.sh']) cpSync(join(ROOT, 'installer', 'linux', f), join(stage, f))
  const tar = join(ARTIFACTS, `zod-agent-linux-${arch()}-installer.tar.gz`)
  run('tar', ['-czf', tar, '-C', ARTIFACTS, 'zod-agent-installer'])
  rmSync(stage, { recursive: true, force: true })
  console.log('Linux installer:', tar, '— unpack it and run ./install.sh')
}

export const assets = () =>
  readdirSync(ARTIFACTS).filter((f) => /^stable-linux-|^zod-agent-linux-.*-installer\.tar\.gz$/.test(f))
