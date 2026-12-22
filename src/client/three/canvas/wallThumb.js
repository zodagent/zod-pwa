// ── One preview of the wallpaper grid that would not load ──────────────────────────────────────────────────────────────────────────────────
// A tile shows the small copy kept on this computer (the library's preview file) and, when that is missing, partial or refused, the picture itself
// from its own address. A single failure is usually passing (a busy server, ten requests at once, a preview still being written), so every source is
// tried, and then every source once more a moment later, before the tile gives up; a tile that gives up shows the picture's name, not a bare word.

const pause = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * @param {(string|undefined)[]} sources addresses to try, best first (the local preview, then the picture)
 * @param {(url: string) => Promise<any>} load fetches and decodes one
 * @param {{ rounds?: number, wait?: number, sleep?: (ms: number) => Promise<void> }} [o]
 */
export async function thumbBitmap(sources, load, { rounds = 2, wait = 1200, sleep = pause } = {}) {
  const list = [...new Set(sources.filter(Boolean))]
  let last = new Error('no address')
  for (let round = 0; round < rounds; round++) {
    if (round) await sleep(wait)
    for (const url of list) {
      try {
        return await load(url)
      } catch (e) {
        last = e
      }
    }
  }
  throw last
}

/** What a tile that could not load says: the picture's name from its address ("misty-forest" for .../Misty_Forest-4k.jpg?x=1). */
export function thumbLabel(url) {
  const file = String(url || '')
    .split(/[?#]/)[0]
    .split('/')
    .filter(Boolean)
    .pop()
  let name = file || ''
  try {
    name = decodeURIComponent(name)
  } catch {
    /* keep it as it is */
  }
  name = name
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/[-_.\s]+/g, ' ')
    .trim()
  return name.length > 26 ? `${name.slice(0, 25)}…` : name || 'Could not load'
}
