// The wallpapers' own names. WallWidgy files are named like "knight-reading-in-rain-01.png"; the app caches them under a hash
// (/zwall/<sha1 of the url>.png), so the name is lost unless it is kept. Names are remembered when a wallpaper is cached, and for ones
// cached before that, rebuilt once from the WallWidgy listings (the hash of each listed address is the cached file's name).
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaultDataDir } from '../core/data-root.js'
import { testPath } from '../core/test-guard.js'
import { pictureOf } from './wallpaper-files.js'

const FILE = () =>
  testPath('ZOD_WALLNAMES_FILE', process.env.ZOD_WALLNAMES_FILE, join(defaultDataDir(), 'wallpapers', 'names.json'))
const KEYWORDS =
  'nature anime space ocean city abstract minimal night forest mountain sunset cyberpunk fantasy landscape sky pixel car dark cat dog girl boy art game neon retro vintage rain snow desert lake river flower tree moon stars galaxy planet robot samurai dragon castle street japan tokyo train bridge road sea beach island waterfall winter autumn spring summer black white blue red green purple orange pink yellow minimalist gradient pattern geometry portrait warrior knight wolf fox bird whale'.split(
    ' ',
  )
export const shaOf = (url) => createHash('sha1').update(String(url)).digest('hex').slice(0, 24)
export function nameFromUrl(u) {
  let base = ''
  try {
    base = decodeURIComponent(new URL(u).pathname.split('/').pop() || '')
  } catch {
    base = String(u).split('/').pop() || ''
  }
  const t = base
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[-_+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return t ? t[0].toUpperCase() + t.slice(1) : ''
}
const load = () => {
  try {
    return JSON.parse(readFileSync(FILE(), 'utf8'))
  } catch {
    return {}
  }
}
const save = (m) => {
  try {
    mkdirSync(join(FILE(), '..'), { recursive: true })
    writeFileSync(FILE(), JSON.stringify(m))
  } catch {
    /* names are a nicety */
  }
}
export function learn(url) {
  const n = nameFromUrl(url)
  if (!n || !/^https?:/.test(url)) return
  const m = load(),
    k = shaOf(url)
  if (m[k] !== n) {
    m[k] = n
    save(m)
  }
}

let backfilled = false
// one pass over the WallWidgy listings; remembers every name it can match to a cached file
export async function backfill(fetchFn = fetch) {
  if (backfilled) return
  backfilled = true
  const m = load()
  if (m._backfilled2) return
  const all = await Promise.allSettled(
    KEYWORDS.map((k) =>
      fetchFn(`https://wallwidgy.vercel.app/api/wallpapers?type=desktop&count=30&query=${k}`, {
        signal: AbortSignal.timeout(8000),
      }).then((r) => r.json()),
    ),
  )
  for (const r of all)
    if (r.status === 'fulfilled')
      for (const u of r.value?.wallpapers || []) {
        const n = nameFromUrl(u)
        if (n) m[shaOf(u)] = n
      }
  if (all.some((r) => r.status === 'fulfilled')) m._backfilled2 = Date.now()
  save(m)
}
// the name for one wallpaper entry of the settings: its own, else looked up by the hash in its address, else a plain label for the built-ins
const junk = (n) => !n || /^image \d+$/i.test(n) || /^wallpapers? [a-z0-9]{10,}$/i.test(n) || /^[a-z0-9]{16,}$/i.test(n)
export function wallpaperName(w, names = load()) {
  if (!w || w.id === '') return 'None'
  if (w.name) return w.name
  if (/^default\.jpg$/.test(w.id)) return 'Default'
  if (/gradiantBlue/.test(w.id || '')) return 'Blue gradient'
  if (w.id === 'zod.jpg') return 'Zod'
  // a picture kept under its own name (desktop/wallpaper-files.js) says what it is called itself
  const own = /\/zwall\/([^/?#\s]+)/.exec(`${String(w.id || '')} ${String(w.src || '')}`)
  const file = own ? pictureOf(decodeURIComponent(own[1])) : ''
  if (file && !/^(?:[0-9a-f]{24}|\d{12,})/.test(file) && !/^(?:thumb|hq|lib|display)_/.test(file))
    return nameFromUrl(file)
  const hex = /([0-9a-f]{24})/.exec(`${String(w.id || '')} ${String(w.src || '')} ${String(w.thumb || '')}`)
  if (hex && names[hex[1]] && !junk(names[hex[1]])) return names[hex[1]]
  if (hex && names[hex[1]]) return names[hex[1]]
  const direct = nameFromUrl(w.id || w.src || '') // an address that has not been cached yet still names itself
  return /^https?:/.test(w.id || '') && direct && !/[0-9a-f]{24}/i.test(direct) ? direct : ''
}
export const namesNow = () => load()
