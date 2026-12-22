// Post-build desktop icon fixups (one entry point for all platforms).
//   - Windows: embed assets/branding/icon.ico into the .exe launchers
//   - Linux:   rewrite the .desktop launcher Icon=/Exec=/StartupWMClass=
// macOS needs no icon fixup. Called by buildScripts/postbuild.mjs (and wired
// into electrobun.config.ts scripts.postBuild).

import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

if (process.platform === 'win32') {
  await applyWindows()
} else if (process.platform === 'linux') {
  applyLinux()
} else {
  console.log('[icons] nothing to do on this platform — skipping')
}

// ── Windows ──────────────────────────────────────────────────────────────────

async function applyWindows() {
  // Electrobun's own icon embedding relies on an `rcedit` dependency that isn't
  // shipped in its prebuilt bundle, so we use the project's rcedit install.
  const { rcedit } = await import('rcedit')

  const ICO = join(process.cwd(), 'src', 'client', 'assets', 'branding', 'icon.ico')
  const targets = ['launcher.exe', 'bun.exe', 'extractor.exe']

  function findExes(dir, out = []) {
    if (!existsSync(dir)) return out
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      let isDir = false
      try {
        isDir = statSync(full).isDirectory()
      } catch {}
      if (isDir) findExes(full, out)
      else if (name.endsWith('.exe')) out.push(full)
    }
    return out
  }

  const exes = findExes(join(process.cwd(), 'build')).filter((p) =>
    targets.some((t) => p.endsWith(`\\${t}`) || p.endsWith(`/${t}`)),
  )

  if (!existsSync(ICO)) {
    console.warn('[icons] src/client/assets/branding/icon.ico missing — skipping')
    return
  }

  for (const exe of exes) {
    try {
      await rcedit(exe, { icon: ICO })
      console.log('[icons] embedded icon ->', exe)
    } catch (e) {
      console.warn('[icons] failed for', exe, String(e))
    }
  }
}

// ── Linux ──────────────────────────────────────────────────────────────────

function applyLinux() {
  // ROOT CAUSE (electrobun 1.18.1): the prebuilt native wrapper
  // (libNativeWrapper.so) hardcodes its X11/GTK WM_CLASS to the string
  // "ElectrobunKitchenSink-dev" — the example app's identity — and ignores the
  // real app name entirely. A desktop environment only shows this app's icon on
  // the running window when the window's WM_CLASS matches the .desktop's
  // StartupWMClass. So we (a) rewrite the bundled .so to report the real app
  // name, and (b) set StartupWMClass to that same name.
  const HARDCODED_WM_CLASS = 'ElectrobunKitchenSink-dev'

  function getWmClass() {
    if (process.env.ELECTROBUN_APP_NAME) return process.env.ELECTROBUN_APP_NAME
    const name = 'Zod Agent'
    const env = process.env.ELECTROBUN_BUILD_ENV || 'stable'
    const sanitized = name.replace(/ /g, '')
    return env === 'stable' ? sanitized : `${sanitized}-${env}`
  }

  const WM_CLASS = getWmClass()

  function patchNativeWrapperWmClass(bundleBinDir) {
    const soPath = join(bundleBinDir, 'libNativeWrapper.so')
    if (!existsSync(soPath)) return
    if (WM_CLASS.length > HARDCODED_WM_CLASS.length) {
      console.warn(`[icons] WM class "${WM_CLASS}" longer than hardcoded "${HARDCODED_WM_CLASS}" — skipping .so patch`)
      return
    }
    const buf = readFileSync(soPath)
    const needle = Buffer.from(HARDCODED_WM_CLASS, 'latin1')
    const idx = buf.indexOf(needle)
    if (idx === -1) return
    const replacement = Buffer.alloc(HARDCODED_WM_CLASS.length, 0)
    Buffer.from(WM_CLASS, 'latin1').copy(replacement)
    replacement.copy(buf, idx)
    writeFileSync(soPath, buf)
    console.log(`[icons] patched WM class in ${soPath} -> "${WM_CLASS}"`)
  }

  function findDesktopFiles(dir, out = []) {
    if (!existsSync(dir)) return out
    for (const name of readdirSync(dir)) {
      const full = join(dir, name)
      let isDir = false
      try {
        isDir = statSync(full).isDirectory()
      } catch {}
      if (isDir) findDesktopFiles(full, out)
      else if (name.endsWith('.desktop')) out.push(full)
    }
    return out
  }

  const desktops = findDesktopFiles(join(process.cwd(), 'build'))
  if (!desktops.length) {
    console.log('[icons] no .desktop file found — skipping')
    return
  }

  let fixed = 0
  for (const desktop of desktops) {
    const resourcesIcon = join(desktop, '..', 'Resources', 'appIcon.png')
    if (!existsSync(resourcesIcon)) {
      console.log('[icons] appIcon.png not found next to', desktop, '— skipping')
      continue
    }
    const absIcon = resourcesIcon
    const absExec = join(desktop, '..', 'bin', 'launcher')

    patchNativeWrapperWmClass(join(desktop, '..', 'bin'))

    let content = readFileSync(desktop, 'utf-8')
    content = content
      .replace(/^Icon=.*$/m, `Icon=${absIcon}`)
      .replace(/^Exec=.*$/m, `Exec=${absExec}`)
      .replace(/^StartupWMClass=.*$/m, `StartupWMClass=${WM_CLASS}`)
    writeFileSync(desktop, content)
    console.log('[icons] patched launcher:', desktop, `(StartupWMClass=${WM_CLASS})`)
    fixed++

    const appsDir = join(homedir(), '.local', 'share', 'applications')
    try {
      mkdirSync(appsDir, { recursive: true })
      const dest = join(appsDir, `${WM_CLASS}.desktop`)
      copyFileSync(desktop, dest)
      console.log('[icons] installed launcher ->', dest)
      const legacy = join(appsDir, 'zod-agent.desktop')
      if (legacy !== dest && existsSync(legacy)) {
        try {
          unlinkSync(legacy)
          console.log('[icons] removed legacy', legacy)
        } catch {}
      }
      const db = spawnSync('update-desktop-database', [appsDir], { stdio: 'inherit' })
      if (db.status !== 0) console.log('[icons] (update-desktop-database not run — non-fatal)')
    } catch (e) {
      console.warn('[icons] could not install .desktop:', String(e))
    }
  }

  console.log(`[icons] fixed ${fixed} launcher(s)`)
}
