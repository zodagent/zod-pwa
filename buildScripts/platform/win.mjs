// Windows (x64). Electrobun builds the app and its own first-install zip; this adds the icon to that program, then builds the setup wizard
// (Inno Setup) around the SAME app folder the updater maintains, so a person who runs the .exe gets an app that updates itself.
//
//   build/stable-win-x64/                          Electrobun's output
//   artifacts/stable-win-x64-ZodAgent.tar.zst      the whole app, as the updater downloads it  <- the setup wizard installs this
//   artifacts/stable-win-x64-ZodAgent-Setup.zip    Electrobun's own first-install program (kept as the fallback download)
//   artifacts/ZodAgent-Setup-<version>.exe         the setup wizard
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brandWindowsSetup } from '../lib/win-setup-icon.mjs'
import { ARTIFACTS, buildApp, CACHE, ensureArtifacts, ROOT, run, version } from './common.mjs'

const iscc = () => {
  const candidates = [
    process.env.ISCC,
    join(process.env.LOCALAPPDATA || '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
    join(process.env['ProgramFiles(x86)'] || '', 'Inno Setup 6', 'ISCC.exe'),
    join(process.env.ProgramFiles || '', 'Inno Setup 6', 'ISCC.exe'),
  ].filter(Boolean)
  return candidates.find((c) => existsSync(c)) || null
}

// The app folder inside the updater's archive, unpacked: Bun reads the zstd, Windows' own tar unpacks it.
function unpackApp() {
  const zst = join(ARTIFACTS, 'stable-win-x64-ZodAgent.tar.zst')
  if (!existsSync(zst)) throw new Error('no stable-win-x64-ZodAgent.tar.zst: the Electrobun build did not finish')
  const stage = join(CACHE, 'win-app')
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(stage, { recursive: true })
  const tarFile = join(CACHE, 'win-app.tar')
  writeFileSync(tarFile, Bun.zstdDecompressSync(readFileSync(zst)))
  const tar = join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe')
  const r = spawnSync(tar, ['-xf', tarFile, '-C', stage], { stdio: 'inherit' })
  rmSync(tarFile, { force: true })
  if (r.status !== 0) throw new Error('could not unpack the app archive')
  const root = readdirSync(stage).find((d) => existsSync(join(stage, d, 'bin', 'launcher.exe')))
  if (!root) throw new Error('the app archive has no bin/launcher.exe')
  return join(stage, root)
}

export async function build() {
  ensureArtifacts()
  buildApp()
  await brandWindowsSetup() // the icon on Electrobun's own first-install program
  const compiler = iscc()
  if (!compiler) {
    console.warn(
      '    note: Inno Setup is not installed (winget install JRSoftware.InnoSetup): publishing the plain first-install zip only',
    )
    return
  }
  const source = unpackApp()
  run(compiler, [
    `/DAppVersion=${version()}`,
    `/DSourceDir=${source}`,
    `/O${ARTIFACTS}`,
    join(ROOT, 'installer', 'windows', 'zod-setup.iss'),
  ])
  console.log('Windows setup wizard:', join(ARTIFACTS, `ZodAgent-Setup-${version()}.exe`))
}

/** The files this build leaves for the release. */
export const assets = () => readdirSync(ARTIFACTS).filter((f) => /^stable-win-|^ZodAgent-Setup-.*\.exe$/.test(f))
