// ── The wallpaper library, kept as files ────────────────────────────────────────────────────────────────────────────────────────────────
// WallWidgy's pictures live in one public storage repository (about 1,900 files, 7 MB each: ~14 GB in all). Asking its random-picture API for
// a page of them took several slow round trips and a "load more" that ran dry. So the list is kept here, as a file, and the small previews are
// downloaded in the background, one file each, so the panel opens from the disk:
//   <wallpapers>/library.json         { at, items: [original url, ...] } in one fixed (shuffled) order
//   <wallpapers>/<name>.<ext>.preview.webp   the preview of one picture (about 30 KB), named like the picture (desktop/wallpaper-files.js)
// The full-size pictures are NOT all downloaded (that is ~14 GB): the one you pick is cached and resized when you choose it (cacheWallpaper).
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bindDesktopWallpaper } from './desktop-bridge.js'
import { setDesktopWallpaper } from './desktop-wallpaper.js'
import { fileNameOf, migrate, variantsOf } from './wallpaper-files.js'

const TREE = 'https://api.github.com/repos/not-ayan/storage/git/trees/main?recursive=1'
const RAW = 'https://raw.githubusercontent.com/not-ayan/storage/main/'
const STALE_MS = 7 * 24 * 60 * 60 * 1000
const PARTIAL_MS = 10 * 60 * 1000 // a list made from samples is tried again soon
const SAMPLE = 'https://wallwidgy.vercel.app/api/wallpapers?count=10'
const preview = (url) => `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=360&output=webp&q=70`

// a fixed shuffle: the same order every time, so a page means the same pictures when you come back
function shuffled(list, seed) {
  let s = [...seed].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7)
  const rnd = () => ((s = (s + 0x6d2b79f5) >>> 0), (((s ^ (s >>> 15)) * (1 | s)) >>> 0) / 4294967296)
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

/**
 * @param {{ dir: string, log?: any, fetchImpl?: typeof fetch, concurrency?: number }} o
 */
export function createWallpaperLibrary({ dir, log = { warn() {}, info() {} }, fetchImpl = fetch, concurrency = 8 }) {
  const indexFile = join(dir, 'library.json')
  const previewName = (url) => variantsOf(fileNameOf(url)).preview
  const thumbFile = (url) => join(dir, previewName(url))
  let index = null
  let building = null
  let running = null
  let filling = false

  const readIndex = () => {
    try {
      index = JSON.parse(readFileSync(indexFile, 'utf8'))
    } catch {
      index = null
    }
    return index
  }

  // GitHub lets an anonymous caller ask for the full list only a few times an hour. When it says no, a sample is gathered from WallWidgy's own
  // random-picture service instead (ten per call, many calls at once): fewer pictures, but the panel works, and the full list is tried again soon.
  async function sampleIndex() {
    const seen = new Set()
    for (let round = 0; round < 12; round++) {
      const got = await Promise.all(
        Array.from({ length: 6 }, () =>
          fetchImpl(`${SAMPLE}&r=${Math.random().toString(36).slice(2)}`, { signal: AbortSignal.timeout(15000) }) // the service caches a repeated address
            .then((r) => r.json())
            .then((j) => (Array.isArray(j.wallpapers) ? j.wallpapers : []))
            .catch(() => []),
        ),
      )
      const before = seen.size
      for (const u of got.flat()) seen.add(u)
      if (seen.size === before && round > 2) break
    }
    return [...seen]
  }

  async function buildIndex() {
    let urls = []
    let partial = false
    let seed = ''
    try {
      const r = await fetchImpl(TREE, { headers: { 'user-agent': 'ZodAgent/1.0' }, signal: AbortSignal.timeout(20000) })
      if (!r.ok) throw new Error(`the wallpaper list answered ${r.status}`)
      const j = await r.json()
      seed = String(j.sha || '')
      urls = (j.tree || [])
        .filter((e) => e.type === 'blob' && e.path.startsWith('main/') && /\.(png|jpe?g|webp)$/i.test(e.path))
        .map((e) => RAW + encodeURI(e.path))
    } catch (e) {
      log.warn('the full wallpaper list was not available, using a sample', { error: String(e?.message || e) })
    }
    if (!urls.length) {
      urls = await sampleIndex()
      partial = true
    }
    if (!urls.length) throw new Error('the wallpaper list was empty')
    mkdirSync(dir, { recursive: true })
    const next = { at: Date.now(), partial, items: shuffled(urls, seed || String(urls.length)) }
    writeFileSync(`${indexFile}.tmp`, JSON.stringify(next))
    renameSync(`${indexFile}.tmp`, indexFile)
    index = next
    return next
  }

  /** The list, from its file; fetched (once at a time) when there is none yet or it is a week old. */
  async function ensureIndex() {
    if (!index) readIndex()
    if (index && Date.now() - index.at < (index.partial ? PARTIAL_MS : STALE_MS)) return index
    building ||= buildIndex()
      .catch((e) => {
        log.warn('wallpaper list could not be built', { error: String(e?.message || e) })
        return index // an older list still works
      })
      .finally(() => {
        building = null
      })
    return building
  }

  /** Download the previews that are missing, a few at a time, in the order they will be shown. Safe to call again: it never runs twice at once. */
  function fill() {
    if (filling || !index) return running || Promise.resolve()
    filling = true
    running = (async () => {
      const todo = index.items.filter((u) => !existsSync(thumbFile(u)))
      let failures = 0
      let next = 0
      const worker = async () => {
        while (next < todo.length && failures < 8) {
          const url = todo[next++]
          try {
            const r = await fetchImpl(preview(url), { signal: AbortSignal.timeout(20000) })
            if (!r.ok) throw new Error(`HTTP ${r.status}`)
            const bytes = new Uint8Array(await r.arrayBuffer())
            if (bytes.length < 200) throw new Error('empty picture')
            writeFileSync(`${thumbFile(url)}.tmp`, bytes)
            renameSync(`${thumbFile(url)}.tmp`, thumbFile(url))
            failures = 0
          } catch {
            failures++ // the service is down or slow: stop after a run of failures, and try again on the next visit
          }
        }
      }
      await Promise.all(Array.from({ length: concurrency }, worker))
    })().finally(() => {
      filling = false
      running = null
    })
    return running
  }

  /** The pictures kept on this computer in full (the sharp copy of up to 4K, made when one is set or downloaded): not the 200 px previews. */
  function downloaded(base) {
    let files = []
    try {
      files = readdirSync(dir).filter((f) => /\.hq\.jpg$/i.test(f))
    } catch {
      /* no folder yet: none downloaded */
    }
    return {
      ok: true,
      total: files.length,
      ready: files.length,
      offset: 0,
      items: files.sort().map((f) => ({ url: `${base}/zwall/${f}`, thumb: `${base}/zwall/${f}` })),
    }
  }

  /** One page of the list: the original address and, once downloaded, the local preview. Starts the background download. */
  async function page(offset, limit, base) {
    if (offset < 0) return downloaded(base) // offset -1: only the pictures downloaded in full
    const idx = await ensureIndex()
    if (!idx) return { ok: false, error: 'the wallpaper list is not available yet' }
    void fill()
    const items = idx.items.slice(offset, offset + limit).map((url) => ({
      url,
      thumb: existsSync(thumbFile(url)) ? `${base}/zwall/${previewName(url)}` : null,
    }))
    const ready = idx.items.reduce((n, u) => n + (existsSync(thumbFile(u)) ? 1 : 0), 0)
    return { ok: true, total: idx.items.length, ready, offset, items }
  }

  /** Give the pictures saved under hashes their own names (once; safe to run again). `names`: what was learned for a hash. */
  function renameOldFiles(names = {}) {
    if (!index) readIndex()
    return migrate({ dir, urls: index?.items || [], names })
  }

  /** show one of these pictures (or a bundled one) as the computer's own desktop picture */
  const desktop = (url, bundledDir) => setDesktopWallpaper(url, { cacheDir: dir, bundledDir })
  bindDesktopWallpaper((url) => desktop(url, null)) // the agent and routines set the desktop picture through this (a picture from the library; the bundled ones come from the window)

  return { page, downloaded, fill, ensureIndex, renameOldFiles, desktop }
}
