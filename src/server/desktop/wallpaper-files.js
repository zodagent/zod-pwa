// ── Wallpaper files: every picture kept under its own name ───────────────────────────────────────────────────────────────────────────────
// A wallpaper from the library is "…/main/knight-reading-in-rain-01.png": that file name IS its name, so it is kept as
//   knight-reading-in-rain-01.png            the picture
//   knight-reading-in-rain-01.png.hq.jpg     the copy shown as the wallpaper (up to 4K)
//   knight-reading-in-rain-01.png.thumb.jpg  the small one in the picker
//   knight-reading-in-rain-01.png.preview.webp  the library's preview
// (the variants carry the whole file name, so a picture that exists as both .png and .jpg stays two pictures). A picture you add yourself keeps
// the name of its file. Earlier versions named every file by a hash of its address; migrate() renames those once and writes legacy.json
// (old name -> new name), which the server consults so a setting that still points at an old name keeps working.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const EXT = /^(png|jpe?g|webp|gif|avif|bmp)$/i
const sha = (text) => createHash('sha1').update(String(text)).digest('hex').slice(0, 24)

/** A name made safe for a file: lower case, letters and digits, single hyphens. */
export const slugOf = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

/** `{ stem, ext }` of a file name or a web address: the last part of its path, decoded, split at the final dot. */
function parts(source) {
  let last = ''
  try {
    last = decodeURIComponent(new URL(source).pathname.split('/').pop() || '')
  } catch {
    last =
      String(source || '')
        .split(/[\\/]/)
        .pop() || ''
  }
  const m = /^(.*)\.([a-z0-9]{2,5})$/i.exec(last)
  return m && EXT.test(m[2]) ? { stem: m[1], ext: m[2].toLowerCase() } : { stem: last, ext: 'png' }
}

/** The name a picture is kept under: from its address, or from the name of a file you added. A name with no letters (an emoji) gets a short code. */
export function fileNameOf(source) {
  const { stem, ext } = parts(source)
  return `${slugOf(stem) || `wallpaper-${sha(source).slice(0, 8)}`}.${ext}`
}

/** The files that belong to one picture. */
export const variantsOf = (file) => ({
  original: file,
  hq: `${file}.hq.jpg`,
  thumb: `${file}.thumb.jpg`,
  preview: `${file}.preview.webp`,
})

/** The name of an added picture that is not taken yet in `dir` (photo.png, then photo-2.png, photo-3.png…). */
export function freeName(dir, wanted, exists = existsSync) {
  const { stem, ext } = parts(wanted)
  const base = slugOf(stem) || 'wallpaper'
  for (let n = 1; n < 1000; n++) {
    const name = `${base}${n === 1 ? '' : `-${n}`}.${ext}`
    if (!exists(join(dir, name))) return name
  }
  return `${base}-${Date.now().toString(36)}.${ext}`
}

/** Which of a file's names was asked for: the name itself, or the picture it belongs to (for deleting every file of one picture). */
export const pictureOf = (name) => String(name).replace(/\.(hq|thumb|preview)\.(jpg|webp)$/i, '')

const readAliases = (dir) => {
  try {
    return JSON.parse(readFileSync(join(dir, 'legacy.json'), 'utf8')) || {}
  } catch {
    return {}
  }
}
/** The current name for a file an older version named by hash, or the name itself. */
export const currentName = (dir, name) => readAliases(dir)[name] || name

/**
 * Rename what earlier versions saved under hashes to the pictures' own names. Safe to run again: it only moves what is still under an old name,
 * never overwrites, and records every move in legacy.json.
 * @param {{ dir: string, urls: string[], names?: Record<string, string> }} o `urls`: every address the library lists; `names`: what was learned for
 *   a hash (names.json), for a cached picture the library no longer lists.
 */
export function migrate({ dir, urls, names = {} }) {
  let files
  try {
    files = new Set(readdirSync(dir))
  } catch {
    return { moved: 0 }
  }
  const aliases = readAliases(dir)
  let moved = 0
  const move = (from, to) => {
    if (!files.has(from) || files.has(to) || from === to) return
    renameSync(join(dir, from), join(dir, to))
    files.delete(from)
    files.add(to)
    aliases[from] = to
    moved++
  }
  const one = (sum, file, ext) => {
    const to = variantsOf(file)
    move(`${sum}.${ext}`, to.original)
    move(`lib_${sum}.webp`, to.preview)
    move(`thumb_${sum}.jpg`, to.thumb)
    move(`hq_${sum}.jpg`, to.hq)
    move(`display_${sum}.jpg`, to.hq)
  }
  const known = new Set()
  for (const url of urls) {
    const sum = sha(url)
    known.add(sum)
    one(sum, fileNameOf(url), parts(url).ext)
  }
  // a cached picture the library does not list: its learned name, when there is one
  for (const f of [...files]) {
    const m = /^([0-9a-f]{24})\.([a-z0-9]{2,5})$/.exec(f)
    if (!m || known.has(m[1]) || !names[m[1]]) continue
    one(m[1], `${slugOf(names[m[1]]) || `wallpaper-${m[1].slice(0, 8)}`}.${m[2]}`, m[2])
  }
  // a picture added by hand was saved as <time>-<name>: it keeps its name
  for (const f of [...files]) {
    const m = /^\d{12,}-(.+\.(?:png|jpe?g|webp|gif|avif|bmp))$/i.exec(f)
    if (!m) continue
    const to = freeName(dir, m[1], (p) => files.has(p.slice(dir.length + 1)))
    move(f, to)
    move(`hq_${f}.jpg`, `${to}.hq.jpg`)
    move(`display_${f}.jpg`, `${to}.hq.jpg`)
  }
  if (moved) writeFileSync(join(dir, 'legacy.json'), JSON.stringify(aliases))
  return { moved }
}
