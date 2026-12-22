// macOS (Apple Silicon and Intel: each is built on a Mac of its own kind). Electrobun builds the .app, sign.js signs it (ad hoc unless a
// Developer ID is set), then the disk image: a window with the app and an Applications folder to drop it on, over the artwork in
// installer/macos. Without create-dmg (brew install create-dmg) a plain image is made instead.
//
//   artifacts/stable-macos-<arch>-ZodAgent.app.tar.zst   what the updater downloads
//   artifacts/ZodAgent-macos-<arch>.dmg                  the disk image (also ZodAgent.dmg on Apple Silicon, the name the website links to)
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { ARTIFACTS, arch, buildApp, CACHE, ensureArtifacts, has, ROOT, run } from './common.mjs'

function findApp() {
  const base = join(ROOT, 'build')
  for (const env of existsSync(base) ? readdirSync(base) : []) {
    if (!env.startsWith('stable')) continue
    const hit = readdirSync(join(base, env)).find((d) => d.endsWith('.app'))
    if (hit) return join(base, env, hit)
  }
  throw new Error('no .app under build/stable-*: the Electrobun build did not finish')
}

function makeDmg(app, out) {
  const stage = join(CACHE, 'mac-dmg')
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(stage, { recursive: true })
  rmSync(out, { force: true })
  const name = app.split('/').pop()
  const bg = join(ROOT, 'installer', 'macos', 'dmg-background.png')
  // an uninstaller on the disk image too (double-click it); the app's own menu has "Uninstall Zod Agent…"
  cpSync(join(ROOT, 'installer', 'macos', 'uninstall.sh'), join(stage, 'Uninstall Zod Agent.command'))
  chmodSync(join(stage, 'Uninstall Zod Agent.command'), 0o755)
  if (has('create-dmg') && existsSync(bg)) {
    cpSync(app, join(stage, name), { recursive: true, verbatimSymlinks: true })
    run('create-dmg', [
      '--volname',
      'Zod Agent',
      '--background',
      bg,
      '--window-pos',
      '200',
      '120',
      '--window-size',
      '660',
      '400',
      '--icon-size',
      '104',
      '--icon',
      name,
      '180',
      '210',
      '--hide-extension',
      name,
      '--app-drop-link',
      '480',
      '210',
      '--no-internet-enable',
      out,
      stage,
    ])
    return
  }
  console.log('create-dmg is not installed (brew install create-dmg): making the plain disk image')
  cpSync(app, join(stage, name), { recursive: true, verbatimSymlinks: true })
  symlinkSync('/Applications', join(stage, 'Applications'))
  run('hdiutil', ['create', '-volname', 'Zod Agent', '-srcfolder', stage, '-ov', '-format', 'UDZO', out])
}

export async function build() {
  ensureArtifacts()
  buildApp()
  run('bun', ['run', 'sign']) // ad hoc without APPLE_SIGN_IDENTITY; notarize with `bun run sign:notarize`
  const out = join(ARTIFACTS, `ZodAgent-macos-${arch()}.dmg`)
  makeDmg(findApp(), out)
  run('codesign', ['--sign', process.env.APPLE_SIGN_IDENTITY || '-', out])
  if (arch() === 'arm64') cpSync(out, join(ARTIFACTS, 'ZodAgent.dmg'))
  console.log('Mac disk image:', out, `(${Math.round(statSync(out).size / 1e6)} MB)`)
}

export const assets = () => readdirSync(ARTIFACTS).filter((f) => /^stable-macos-|^ZodAgent(-macos-.*)?\.dmg$/.test(f))
