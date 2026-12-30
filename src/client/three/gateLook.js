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

/** The splash and the setup panel in the chosen theme at once (the saved colours of the last theme no longer apply). */
export function showTheme(win, theme) {
  const light = theme === 'light' || (theme === 'auto' && win.matchMedia?.('(prefers-color-scheme: light)').matches)
  for (const e of [win.document.getElementById('zboot'), win.document.getElementById('zgate')]) {
    if (!e) continue
    delete e.dataset.t
    e.dataset.look = light ? 'light' : 'dark'
  }
  for (const k of ['--zp', '--zi', '--za']) win.document.documentElement.style.removeProperty(k)
}

export function setTheme(win, theme) {
  writeSettings(win, { theme, cTheme: 'zod' })
  try {
    win.localStorage.removeItem('zod3.splash') // the colours the splash wore are the old theme's
  } catch {}
  showTheme(win, theme)
}

/** Another wallpaper from the library, at random: kept for the app, shown in the splash now. Returns its name, or '' when the library did not answer. */
export async function shuffleWall(win) {
  try {
    const first = await (await win.fetch('/api/wallpaper/library?offset=0&limit=1')).json()
    const total = Number(first?.total || 0)
    if (!total) return ''
    const at = Math.floor(Math.random() * total)
    const j = await (await win.fetch(`/api/wallpaper/library?offset=${at}&limit=1`)).json()
    const url = String(j?.items?.[0]?.url || '')
    if (!url) return ''
    win.localStorage.setItem(WALL, JSON.stringify(url))
    writeSettings(win, { wallUrl: url, wallOn: true })
    const splash = win.document.getElementById('zboot')
    splash?.style.setProperty('--wall', `url("${url}")`)
    const name = decodeURIComponent(url.split('/').pop() || '').replace(/\.[a-z]+$/i, '')
    const label = win.document.getElementById('zwn')
    if (label) label.textContent = name
    return name
  } catch {
    return ''
  }
}
