// The wallpaper library without a server. The list of pictures is a file shipped with the app (wallpapers/library.json: about 1,900 pictures in a
// public GitHub repository); the pictures load straight from GitHub, and previews and screen-size copies come through the public image proxy
// wsrv.nl (it resizes, and allows web pages to use the pictures). A picture the person adds is kept in this browser.

import { libraryFromTree, WALL_SAMPLE, WALL_TREE } from '../../../shared/wallpaper-order.js'

const PROXY = 'https://wsrv.nl/'
const via = (url, w, q, out) => `${PROXY}?url=${encodeURIComponent(url)}&w=${w}&output=${out}&q=${q}`
export const previewOf = (url) => via(url, 360, 70, 'webp')
export const screenOf = (url) => via(url, 2560, 88, 'webp')

const STALE_MS = 7 * 24 * 60 * 60 * 1000
const PARTIAL_MS = 10 * 60 * 1000

/**
 * The list, as the previous version kept it: read from the repository's own file list, kept (here in this browser) and looked at again after a week.
 * The shipped copy answers at once and when GitHub will not (its anonymous limit is a few calls an hour); WallWidgy's picture API is the last resort.
 */
export function createLibrary({ files, fetchImpl, shipped, now = () => Date.now() }) {
  const FILE = 'cache/wallpaper-library.json'
  let cache = null
  let building = null

  const read = async () => {
    try {
      return JSON.parse((await files.read(FILE)) || 'null')
    } catch {
      return null
    }
  }
  const save = async (idx) => {
    cache = idx
    await files.write(FILE, JSON.stringify(idx))
    return idx
  }
  async function sample() {
    const seen = new Set()
    for (let round = 0; round < 3; round++) {
      const got = await Promise.all(
        Array.from({ length: 6 }, () =>
          fetchImpl(`${WALL_SAMPLE}&r=${Math.random().toString(36).slice(2)}`)
            .then((r) => r.json())
            .then((j) => (Array.isArray(j.wallpapers) ? j.wallpapers : []))
            .catch(() => []),
        ),
      )
      for (const u of got.flat()) seen.add(u)
    }
    return [...seen]
  }
  async function build() {
    const r = await fetchImpl(WALL_TREE)
    if (!r.ok) throw new Error(`the wallpaper list answered ${r.status}`)
    const items = libraryFromTree(await r.json())
    if (items.length < 100) throw new Error('the wallpaper list was short')
    return save({ at: now(), partial: false, items })
  }
  const refresh = () => {
    if (!building)
      building = build()
        .catch(() => null)
        .finally(() => {
          building = null
        })
    return building
  }

  return {
    async list() {
      cache ||= await read()
      if (cache && now() - cache.at < (cache.partial ? PARTIAL_MS : STALE_MS)) return cache.items
      const have = cache?.items?.length ? cache.items : await shipped()
      if (have.length) {
        void refresh() // looked at again in the background; this page already has a list
        return have
      }
      const built = await refresh()
      if (built) return built.items
      const items = await sample()
      if (items.length) await save({ at: now(), partial: true, items })
      return items
    },
  }
}

const json = (body, status = 200) => ({ status, json: body })
const parse = (text) => {
  try {
    return JSON.parse(text || '{}')
  } catch {
    return {}
  }
}

/** `loadList` returns the library's items (original addresses). Answers like the old server's GET /api/wallpaper/library. */
export function createWallpaperRoutes({ files, loadList }) {
  async function library(search) {
    const q = new URLSearchParams(search)
    const list = await loadList()
    const offset = Number(q.get('offset') ?? 0)
    const limit = Math.min(200, Math.max(1, Number(q.get('limit') ?? 24)))
    // offset -1 asks for the pictures already kept on this computer in full: this browser keeps none, so the splash picks one from the list
    const items = offset < 0 ? [] : list.slice(offset, offset + limit).map((url) => ({ url, thumb: previewOf(url) }))
    return json({ ok: true, total: list.length, ready: list.length, offset: Math.max(0, offset), items })
  }

  const cache = (bodyText) => {
    const url = String(parse(bodyText).url || '')
    return /^https?:\/\//.test(url)
      ? json({ ok: true, url: screenOf(url) })
      : json({ ok: false, error: 'an address is needed' })
  }

  async function save(bodyText) {
    const { dataUrl } = parse(bodyText)
    if (!/^data:image\/(png|jpe?g|webp|gif);base64,/.test(String(dataUrl || '')))
      return json({ ok: false, error: 'a picture is needed' })
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    await files.write(`uploads/${id}`, dataUrl)
    return json({ ok: true, url: `/api/wallpaper/upload/${id}` })
  }

  async function upload(path) {
    const id = decodeURIComponent(path.slice('/api/wallpaper/upload/'.length))
    const data = /^[a-z0-9]+$/.test(id) ? await files.read(`uploads/${id}`) : null
    return data ? { status: 200, dataUrl: data } : json({ ok: false, error: 'not found' }, 404)
  }

  return async function wallpaper(method, path, search, bodyText) {
    if (path === '/api/wallpaper/library') return library(search)
    if (path === '/api/wallpaper/cache' && method === 'POST') return cache(bodyText)
    if (path === '/api/wallpaper/save' && method === 'POST') return save(bodyText)
    if (path.startsWith('/api/wallpaper/upload/') && method === 'GET') return upload(path)
    if (path === '/api/wallpaper/desktop')
      return json({ ok: false, error: 'setting the desktop picture needs the Zod daemon on a computer' })
    return null
  }
}
