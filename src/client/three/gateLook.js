// The look, set on the splash: the theme (dark, light, or the system's) and the wallpaper. They are written where the app reads them when it opens (this browser's `zod3.settings`
// and `zod3.wallUrl`, the same keys the app saves them in), so what is chosen here is what the app opens with.
const SETTINGS = 'zod3.settings'
const WALL = 'zod3.wallUrl'

const readJson = (win, key, fallback) => {
  try {
    return JSON.parse(win.localStorage.getItem(key) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
const writeSettings = (win, patch) => {
  try {
    win.localStorage.setItem(SETTINGS, JSON.stringify({ ...readJson(win, SETTINGS, {}), ...patch }))
  } catch {}
}

/** What is chosen now: { theme: 'dark' | 'light' | 'auto', wall: name of the wallpaper }. */
export function lookNow(win) {
  const s = readJson(win, SETTINGS, {})
  const url = String(readJson(win, WALL, '') || s.wallUrl || '')
  const name = url ? decodeURIComponent(url.split('/').pop() || '').replace(/\.[a-z]+$/i, '') : ''
  return { theme: s.theme === 'dark' || s.theme === 'light' ? s.theme : 'auto', wall: name }
}

// the app's own colours for its two looks (paper, ink, accent): the splash wears these, not a plain white
const PALETTE = {
  dark: ['#1d1c1b', '#f4f2ec', '#e8b84a'],
  light: ['#ebe9e3', '#1b1a18', '#b07d12'],
}

/** The splash and the setup panel in the chosen theme at once, in the app's colours for it. */
export function showTheme(win, theme) {
  const light = theme === 'light' || (theme === 'auto' && win.matchMedia?.('(prefers-color-scheme: light)').matches)
  const [paper, ink, accent] = PALETTE[light ? 'light' : 'dark']
  const root = win.document.documentElement.style
  root.setProperty('--zp', paper)
  root.setProperty('--zi', ink)
  root.setProperty('--za', accent)
  root.background = paper
  for (const e of [win.document.getElementById('zboot'), win.document.getElementById('zgate')]) if (e) e.dataset.t = '1'
}

/** Whether the page already has colours (the app saved them when it last ran). */
export const hasColours = (win) => !!win.document.documentElement.style.getPropertyValue('--zp')

export function setTheme(win, theme) {
  writeSettings(win, { theme, cTheme: 'zod' })
  try {
    win.localStorage.removeItem('zod3.splash') // the old theme's colours are not the next start's (the app saves its own when it runs)
  } catch {}
  showTheme(win, theme)
}

/** This picture is the wallpaper: kept for the app, shown in the splash now. Returns its name. */
export function setWall(win, url) {
  win.localStorage.setItem(WALL, JSON.stringify(url))
  writeSettings(win, { wallUrl: url, wallOn: true })
  win.document.getElementById('zboot')?.style.setProperty('--wall', `url("${url}")`)
  const name = decodeURIComponent(url.split('/').pop() || '').replace(/\.[a-z]+$/i, '')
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

/** Another wallpaper from the library, at random. Returns its name, or '' when the library did not answer. */
export async function shuffleWall(win) {
  const { total } = await wallPage(win, 0, 1)
  if (!total) return ''
  const { items } = await wallPage(win, Math.floor(Math.random() * total), 1)
  return items[0]?.url ? setWall(win, String(items[0].url)) : ''
}
