// ── The computer's own desktop picture ───────────────────────────────────────────────────────────────────────────────────────────────────
// The wallpaper settings can use the chosen picture behind the app, as the picture behind the whole desktop, or both. This is the desktop half:
// it finds the picture file Zod keeps (the cache folder, or the bundled wallpapers), then asks the system to show it. Nothing is installed and
// no shell is used: each system's own command gets the file path as an argument.
//   Linux    GNOME / Cinnamon / MATE (gsettings), KDE Plasma (plasma-apply-wallpaperimage), Xfce (xfconf-query), then feh for a bare window manager
//   macOS    System Events (every desktop)
//   Windows  SystemParametersInfo (the same call the Settings app makes)

import { spawn } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import { resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const IMAGE = /\.(png|jpe?g|webp|bmp|gif)$/i

const inside = (file, dir) => !!dir && (file === resolve(dir) || file.startsWith(resolve(dir) + sep))

/** the picture file a wallpaper address stands for, only ever inside the folders Zod keeps its wallpapers in; null when it is not one */
export function wallpaperFile(url, { cacheDir, bundledDir }) {
  let path = ''
  try {
    path = decodeURIComponent(new URL(String(url), 'http://127.0.0.1').pathname)
  } catch {
    return null
  }
  const cached = /^\/zwall\/([^/]+)$/.exec(path),
    bundled = /^\/(?:zwall-asset|wallpapers)\/(.+)$/.exec(path.replace(/^\/\.\//, '/')),
    file = cached
      ? resolve(cacheDir, cached[1])
      : bundled && bundledDir
        ? resolve(bundledDir, bundled[1].replace(/^wallpapers\//, ''))
        : ''
  const home = cached ? cacheDir : bundledDir
  if (!file || !IMAGE.test(file) || !inside(file, home) || !existsSync(file) || statSync(file).isDirectory())
    return null
  return file
}

function run(cmd, args, env = {}, ms = 15000) {
  return new Promise((done) => {
    let out = ''
    let child
    try {
      child = spawn(cmd, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        env: { ...process.env, ...env },
      })
    } catch {
      return done({ ok: false, missing: true })
    }
    const timer = setTimeout(() => child.kill(), ms)
    child.stdout.on('data', (d) => {
      out += d
    })
    child.stderr.on('data', (d) => {
      out += d
    })
    child.on('error', () => {
      clearTimeout(timer)
      done({ ok: false, missing: true })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      done({ ok: code === 0, out: out.trim() })
    })
  })
}

const WINDOWS = `$p=$env:ZOD_PICTURE
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class W { [DllImport("user32.dll",CharSet=CharSet.Auto)] public static extern int SystemParametersInfo(int a,int b,string c,int d); }'
Set-ItemProperty 'HKCU:\\Control Panel\\Desktop' WallpaperStyle '10'
Set-ItemProperty 'HKCU:\\Control Panel\\Desktop' TileWallpaper '0'
if ([W]::SystemParametersInfo(20,0,$p,3) -eq 0) { exit 1 }`

async function onLinux(file) {
  const uri = pathToFileURL(file).href
  for (const schema of ['org.gnome.desktop.background', 'org.cinnamon.desktop.background', 'org.mate.background']) {
    const a = await run('gsettings', [
      'set',
      schema,
      schema.includes('mate') ? 'picture-filename' : 'picture-uri',
      schema.includes('mate') ? file : uri,
    ])
    if (!a.ok) continue
    if (schema.startsWith('org.gnome')) await run('gsettings', ['set', schema, 'picture-uri-dark', uri])
    await run('gsettings', ['set', schema, 'picture-options', 'zoom'])
    return { ok: true, via: schema }
  }
  if ((await run('plasma-apply-wallpaperimage', [file])).ok) return { ok: true, via: 'KDE Plasma' }
  const props = await run('xfconf-query', ['-c', 'xfce4-desktop', '-l'])
  if (props.ok) {
    const keys = props.out.split('\n').filter((k) => k.endsWith('/last-image'))
    let done = 0
    for (const k of keys) if ((await run('xfconf-query', ['-c', 'xfce4-desktop', '-p', k, '-s', file])).ok) done++
    if (done) return { ok: true, via: 'Xfce' }
  }
  if ((await run('feh', ['--bg-fill', file])).ok) return { ok: true, via: 'feh' }
  return {
    ok: false,
    error: 'This desktop is not one Zod can set the picture on (tried GNOME, Cinnamon, MATE, KDE, Xfce and feh).',
  }
}

/** show this picture file on the desktop; { ok, via } or { ok: false, error } in plain words */
async function setDesktopPicture(file, platform = process.platform) {
  if (platform === 'darwin') {
    const r = await run('osascript', [
      '-e',
      'on run argv',
      '-e',
      'tell application "System Events" to tell every desktop to set picture to (item 1 of argv)',
      '-e',
      'end run',
      file,
    ])
    return r.ok
      ? { ok: true, via: 'macOS' }
      : { ok: false, error: `macOS did not accept the picture${r.out ? `: ${r.out}` : ''}` }
  }
  if (platform === 'win32') {
    const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS], { ZOD_PICTURE: file })
    return r.ok ? { ok: true, via: 'Windows' } : { ok: false, error: 'Windows did not accept the picture.' }
  }
  return onLinux(file)
}

/** the whole step: an address from the app, a picture on the desktop */
export async function setDesktopWallpaper(url, dirs) {
  const file = wallpaperFile(url, dirs)
  if (!file) return { ok: false, error: 'That picture is not one Zod keeps on this computer yet.' }
  return setDesktopPicture(file)
}
