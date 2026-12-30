// The look, set on the splash: the theme (dark, light, the system's, or a colour of one's own) and the wallpaper. The daemon's hub keeps them as the settings the app reads
// (`appearance`, `colorTheme`, `wallUrl`), so what is chosen here is what the app opens with. The splash wears the app's own colours for the theme in use.
const SETTINGS = 'zod3.settings' // this browser's copy of the app's settings: a colour theme of one's own (an object) is kept here, as the app keeps it

// the app's own colours for its two looks: [page, text, accent, side panel]
export const PALETTE = {
  dark: ['#1d1c1b', '#f4f2ec', '#e8b84a', '#262625'],
  light: ['#ebe9e3', '#1b1a18', '#b07d12', '#e0ddd5'],
}

const readJson = (win, key, fallback) => {
  try {
    return JSON.parse(win.localStorage.getItem(key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
const customOf = (win) => readJson(win, SETTINGS, {}).customTheme || null

const nameOf = (url) => (url ? decodeURIComponent(url.split('/').pop() || '').replace(/\.[a-z]+$/i, '') : '')

/** What is chosen now, from what the daemon says (`j.models.look`): { theme, colour: 'default' | 'custom' | name, wall: name }. An older daemon does not say: the app's own default (dark). */
export function lookNow(j) {
  const l = j?.models?.look
  const a = l?.appearance
  return {
    theme: a === 'light' || a === 'auto' ? a : 'dark',
    colour: l?.colorTheme || 'default',
    wall: nameOf(String(l?.wallUrl || '')),
  }
}

const systemLight = (win) => !!win.matchMedia?.('(prefers-color-scheme: light)').matches

/** The colours [page, text, accent] a look wears: its own, or the custom theme's. */
export function coloursOf(win, look) {
  if (look.colour === 'custom') {
    const c = customOf(win)
    if (c) return [c.b1, c.content, c.primary]
  }
  const light = look.theme === 'light' || (look.theme === 'auto' && systemLight(win))
  return PALETTE[light ? 'light' : 'dark'].slice(0, 3)
}

/** The splash and the setup panel in these colours at once. */
export function showLook(win, look) {
  const [paper, ink, accent] = coloursOf(win, look)
  const root = win.document.documentElement.style
  root.setProperty('--zp', paper)
  root.setProperty('--zi', ink)
  root.setProperty('--za', accent)
  root.background = paper
  for (const e of [win.document.getElementById('zboot'), win.document.getElementById('zgate')]) if (e) e.dataset.t = '1'
}

/** Whether the page already has colours (the app saved them when it last ran). */
export const hasColours = (win) => !!win.document.documentElement.style.getPropertyValue('--zp')

// ---- a theme from one colour: its page, side, text and accents are made from it
const parse = (win, text) => {
  const c = win.document.createElement('canvas').getContext('2d')
  if (!c) return null
  c.fillStyle = '#010203'
  c.fillStyle = String(text).trim()
  const v = c.fillStyle
  if (v === '#010203' && !/^#?010203$/i.test(String(text).trim())) return null // not a colour
  const h = /^#([0-9a-f]{6})$/i.exec(v)
  return h ? h[1].toLowerCase() : null
}
const mix = (a, b, t) => {
  const n = (x) => [0, 2, 4].map((i) => Number.parseInt(x.slice(i, i + 2), 16))
  const [p, q] = [n(a), n(b)]
  return p
    .map((v, i) =>
      Math.round(v + (q[i] - v) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
}

/** "teal", "#7a5cff", "rgb(...)": the colour as a theme (the mode of the look in use). Kept as the app's custom theme; returns it, or null when the words are not a colour. */
export function colourTheme(win, text, mode) {
  const hex = parse(win, text)
  if (!hex) return null
  const dark = mode !== 'light'
  const base = dark ? '121212' : 'fafaf7'
  const content = dark ? 'efede7' : '2b2a28'
  const b1 = mix(base, hex, dark ? 0.1 : 0.05)
  const t = {
    mode: dark ? 'dark' : 'light',
    b1: `#${b1}`,
    b2: `#${mix(b1, content, 0.06)}`,
    b3: `#${mix(b1, content, 0.12)}`,
    content: `#${content}`,
    primary: `#${hex}`,
    secondary: `#${mix(hex, content, 0.5)}`,
    accent: `#${mix(hex, 'ffffff', 0.25)}`,
  }
  try {
    win.localStorage.setItem(SETTINGS, JSON.stringify({ ...readJson(win, SETTINGS, {}), customTheme: t }))
  } catch {}
  return t
}

/** This picture is shown as the splash's wallpaper now. Returns its name. */
export function showWall(win, url) {
  win.document.getElementById('zboot')?.style.setProperty('--wall', `url("${url}")`)
  const name = nameOf(url)
  const label = win.document.getElementById('zwn')
  if (label) label.textContent = name
  return name
}

/** A page of the library: [{ url, thumb }] and how many there are in all. */
export async function wallPage(win, offset, limit) {
  try {
    const j = await (await win.fetch(`/api/wallpaper/library?offset=${offset}&limit=${limit}`)).json()
    return { items: Array.isArray(j?.items) ? j.items : [], total: Number(j?.total || 0) }
  } catch {
    return { items: [], total: 0 }
  }
}

/** The address of a wallpaper from the library, at random ('' when the library did not answer). */
export async function randomWall(win) {
  const { total } = await wallPage(win, 0, 1)
  if (!total) return ''
  const { items } = await wallPage(win, Math.floor(Math.random() * total), 1)
  return String(items[0]?.url || '')
}

/** The strongest colour of the splash's wallpaper as '#rrggbb' (the picture is read at 24 x 24), or '' when it cannot be read (a picture from another site may refuse). */
export async function wallAccent(win) {
  try {
    const css = win.document.getElementById('zboot')?.style.getPropertyValue('--wall') || ''
    const src = /url\(["']?(.*?)["']?\)/.exec(css)?.[1]
    if (!src) return ''
    const img = new win.Image()
    img.crossOrigin = 'anonymous'
    await new Promise((res, rej) => {
      img.onload = res
      img.onerror = rej
      img.src = src
    })
    const c = win.document.createElement('canvas')
    c.width = c.height = 24
    const g = c.getContext('2d')
    g.drawImage(img, 0, 0, 24, 24)
    const d = g.getImageData(0, 0, 24, 24).data
    let best = ''
    let top = -1
    for (let i = 0; i < d.length; i += 4) {
      const [r, gr, b] = [d[i], d[i + 1], d[i + 2]]
      const mx = Math.max(r, gr, b)
      const mn = Math.min(r, gr, b)
      const score = (mx - mn) * (mx > 60 ? 1 : 0.3) // vivid, not black
      if (score > top) {
        top = score
        best = [r, gr, b].map((v) => v.toString(16).padStart(2, '0')).join('')
      }
    }
    return best ? `#${best}` : ''
  } catch {
    return ''
  }
}
