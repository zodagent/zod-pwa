// Electrobun cannot put the app icon on the Windows first-install program ("Zod Agent-Setup.exe": its own rcedit step fails), so the
// installer showed a plain blue icon. This puts icon.ico on it and rebuilds the first-install zip around it
// (Zod Agent-Setup.exe + .installer/<metadata, archive>), the layout Electrobun makes.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { rcedit } from 'rcedit'
import { ROOT } from './paths.js'

export async function brandWindowsSetup() {
  const base = join(ROOT, 'build')
  const env = readdirSync(base).find((d) => /^stable-win/.test(d))
  if (!env) throw new Error('no build/stable-win-* folder: build the app first')
  const dir = join(base, env)
  const exe = join(dir, 'Zod Agent-Setup.exe')
  const ico = join(ROOT, 'src', 'client', 'assets', 'branding', 'icon.ico')
  if (!existsSync(exe)) throw new Error(`missing ${exe}`)
  await rcedit(exe, { icon: ico })

  const stage = join(ROOT, '.build-cache', 'win-setup-zip')
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(join(stage, '.installer'), { recursive: true })
  cpSync(exe, join(stage, 'Zod Agent-Setup.exe'))
  for (const f of ['Zod Agent-Setup.metadata.json', 'Zod Agent-Setup.tar.zst'])
    cpSync(join(dir, f), join(stage, '.installer', f))
  const zip = join(ROOT, 'artifacts', 'stable-win-x64-ZodAgent-Setup.zip')
  rmSync(zip, { force: true })
  const r = spawnSync(
    process.platform === 'win32' ? join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe') : 'tar', // Windows' own bsdtar: a Git-Bash GNU tar reads C: as a host
    ['-a', '-c', '-f', zip, '-C', stage, '.'],
    { stdio: 'inherit' },
  )
  if (r.status !== 0) throw new Error('could not rebuild the Windows first-install zip')
  console.log('Windows first-install zip with the app icon:', zip)
}
