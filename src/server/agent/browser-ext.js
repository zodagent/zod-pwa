// ── The Chrome extension: carried by the app, written out for Chrome, and one call to set it up ─────────────────────────────────────────────
// The extension's files are inside the app's own code (extension-pack.js, made by buildScripts/pack-extension.mjs), so every install has
// them, from a checkout or a download. Chrome cannot be told to install an unpacked extension (and no longer accepts --load-extension in
// the stable browser), so the nearest thing to one click is: write the folder, open Chrome at chrome://extensions, put the folder's path on
// the clipboard (the window does that) and show the folder; the person turns on Developer mode and presses Load unpacked, once. After that
// the extension finds this app by itself and pairs (browser.js), and the app keeps the folder current on every update.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { dataFolder } from '../core/data-root.js'
import { WINDOW_TOKEN } from '../hub/origin-guard.js'
import { EXTENSION_PACK } from './extension-pack.js'

// ── the files ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
let packed = null
/** { 'manifest.json': Buffer, ... } from the embedded pack */
function packFiles() {
  if (packed) return packed
  const raw = JSON.parse(gunzipSync(Buffer.from(EXTENSION_PACK, 'base64')).toString('utf8'))
  packed = Object.fromEntries(
    Object.entries(raw).map(([name, v]) => [
      name,
      typeof v === 'string' ? Buffer.from(v, 'utf8') : Buffer.from(v.b, 'base64'),
    ]),
  )
  return packed
}

function diskFiles(dir) {
  const out = {}
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name)
      if (statSync(p).isDirectory()) walk(p)
      else if (!name.startsWith('.') && name !== 'README.md')
        out[relative(dir, p).split(/[\\/]/).join('/')] = readFileSync(p)
    }
  }
  walk(dir)
  return out
}

// ── the zip ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
export const crc32 = (buf) => {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
const u16 = (n) => {
  const b = Buffer.alloc(2)
  b.writeUInt16LE(n)
  return b
}
const u32 = (n) => {
  const b = Buffer.alloc(4)
  b.writeUInt32LE(n >>> 0)
  return b
}

// a zip of the extension's files under one folder, "zod-browser/" (stored, no compression, no library); from a folder when one is given
export function extensionZip(dir) {
  const files = dir ? diskFiles(dir) : packFiles()
  const parts = []
  const central = []
  let offset = 0
  for (const [rel, data] of Object.entries(files)) {
    const name = Buffer.from(`zod-browser/${rel}`)
    const crc = crc32(data)
    const head = Buffer.concat([
      u32(0x04034b50),
      u16(20),
      u16(0x0800),
      u16(0),
      u16(0),
      u16(0x21),
      u32(crc),
      u32(data.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      name,
    ])
    parts.push(head, data)
    central.push(
      Buffer.concat([
        u32(0x02014b50),
        u16(20),
        u16(20),
        u16(0x0800),
        u16(0),
        u16(0),
        u16(0x21),
        u32(crc),
        u32(data.length),
        u32(data.length),
        u16(name.length),
        u16(0),
        u16(0),
        u16(0),
        u16(0),
        u32(0),
        u32(offset),
        name,
      ]),
    )
    offset += head.length + data.length
  }
  const cd = Buffer.concat(central)
  return Buffer.concat([
    ...parts,
    cd,
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(central.length),
    u16(central.length),
    u32(cd.length),
    u32(offset),
    u16(0),
  ])
}

// the extension's version, read from its manifest (the app compares it with the one the browser reports)
export const extensionVersion = () => {
  try {
    return JSON.parse(packFiles()['manifest.json'].toString('utf8')).version
  } catch {
    return ''
  }
}

// ── the folder Chrome loads ───────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** The folder the person points Chrome at: inside this app's data folder, so it is the same after every update and on every system. */
const extensionFolder = () => join(dataFolder(), 'browser-extension', 'zod-browser')

/**
 * Make the folder match the extension this app carries: write every file that is missing or different, remove what is no longer part of it.
 * It is written in place (never replaced as a whole), so a Chrome that has it loaded keeps its path; after an update Chrome needs the reload
 * arrow on the extension's card.
 * @returns {{ path: string, version: string, changed: number }}
 */
export function ensureExtensionFolder(dir = extensionFolder()) {
  const files = packFiles()
  let changed = 0
  mkdirSync(dir, { recursive: true })
  for (const [rel, data] of Object.entries(files)) {
    const p = join(dir, ...rel.split('/'))
    let same = false
    try {
      same = readFileSync(p).equals(data)
    } catch {
      /* not there yet */
    }
    if (same) continue
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, data)
    changed++
  }
  for (const rel of Object.keys(diskFiles(dir))) {
    if (files[rel]) continue
    rmSync(join(dir, ...rel.split('/')), { force: true })
    changed++
  }
  return { path: dir, version: extensionVersion(), changed }
}

// ── opening Chrome and the folder ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const launch = (cmd, args) => {
  try {
    const p = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: false })
    p.on('error', () => {})
    p.unref()
    return true
  } catch {
    return false
  }
}

// The browsers that run this extension (they all take a Chrome extension; Chrome, Edge and Brave have the side panel it uses). Each has its own
// address for the extensions page. Where each keeps its program differs per system.
const BROWSERS = [
  {
    id: 'chrome',
    name: 'Chrome',
    scheme: 'chrome',
    win: ['Google/Chrome/Application/chrome.exe'],
    mac: 'Google Chrome',
    linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/opt/google/chrome/chrome'],
  },
  {
    id: 'edge',
    name: 'Edge',
    scheme: 'edge',
    win: ['Microsoft/Edge/Application/msedge.exe'],
    mac: 'Microsoft Edge',
    linux: ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable', '/opt/microsoft/msedge/msedge'],
  },
  {
    id: 'brave',
    name: 'Brave',
    scheme: 'brave',
    win: ['BraveSoftware/Brave-Browser/Application/brave.exe'],
    mac: 'Brave Browser',
    linux: ['/usr/bin/brave-browser', '/usr/bin/brave'],
  },
  {
    id: 'vivaldi',
    name: 'Vivaldi',
    scheme: 'vivaldi',
    win: ['Vivaldi/Application/vivaldi.exe'],
    mac: 'Vivaldi',
    linux: ['/usr/bin/vivaldi', '/usr/bin/vivaldi-stable'],
  },
  {
    id: 'opera',
    name: 'Opera',
    scheme: 'opera',
    win: ['Programs/Opera/opera.exe', 'Opera/opera.exe'],
    mac: 'Opera',
    linux: ['/usr/bin/opera'],
  },
  {
    id: 'chromium',
    name: 'Chromium',
    scheme: 'chrome',
    win: ['Chromium/Application/chrome.exe'],
    mac: 'Chromium',
    linux: ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium'],
  },
]

/** The browsers found on this computer: [{ id, name, page, cmd, args(url) }], in the order above. `exists` is injectable for tests. */
export function installedBrowsers(platform = process.platform, env = process.env, exists = existsSync) {
  const found = []
  for (const b of BROWSERS) {
    const page = `${b.scheme}://extensions`
    let cmd = ''
    let args = (url) => [url]
    if (platform === 'win32') {
      const roots = ['LOCALAPPDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)'].map((v) => env[v]).filter(Boolean)
      cmd = roots.flatMap((r) => b.win.map((rel) => join(r, ...rel.split('/')))).find((p) => exists(p)) || ''
    } else if (platform === 'darwin') {
      if (exists(`/Applications/${b.mac}.app`)) {
        cmd = 'open'
        args = (url) => ['-a', b.mac, url]
      }
    } else cmd = b.linux.find((p) => exists(p)) || ''
    if (cmd) found.push({ id: b.id, name: b.name, page, cmd, args })
  }
  return found
}
const revealCmd = (dir, platform = process.platform) =>
  platform === 'win32' ? ['explorer.exe', [dir]] : platform === 'darwin' ? ['open', [dir]] : ['xdg-open', [dir]]

/**
 * The whole setup in one call: the folder is written, the chosen browser (else the first one found) opens at its extensions page, and the folder is shown.
 * @returns {{ ok: true, path: string, version: string, browser: string, chrome: boolean, revealed: boolean }}
 */
export function setupExtension({ open = true, reveal = true, browser = '' } = {}) {
  const made = ensureExtensionFolder()
  const list = open ? installedBrowsers() : []
  const pick = list.find((b) => b.id === browser) || list[0]
  const opened = !!pick && launch(pick.cmd, pick.args(pick.page))
  const [cmd, args] = revealCmd(made.path)
  const revealed = reveal && launch(cmd, args)
  return { ok: true, path: made.path, version: made.version, browser: pick?.name || '', chrome: opened, revealed }
}

/**
 * The extension's routes, for the browser route in local-hub.js: GET extension.zip, POST extension/setup, GET frame.
 * @returns {null | { zip: Buffer } | { json: object, status?: number }}
 */
export async function extensionRoute({ method, seg, body }) {
  if (method === 'GET' && seg[1] === 'extension.zip') return { zip: extensionZip() }
  // The side panel shows the app in a frame. A frame is a cross-site page load with no Origin and no usable referrer (a browser sends none
  // from an extension), which the guard (hub/origin-guard.js) refuses like any website's. This route, which only an extension's own
  // requests (they carry its Origin) or the app's can reach, hands the panel the key the window uses; the panel puts it on the frame's address.
  if (method === 'GET' && seg[1] === 'frame') return { json: { ok: true, token: WINDOW_TOKEN } }
  if (method === 'POST' && seg[1] === 'extension' && seg[2] === 'setup') {
    const b = await body().catch(() => ({}))
    return {
      json: setupExtension({ open: b.open !== false, reveal: b.reveal !== false, browser: String(b.browser || '') }),
    }
  }
  return null
}
