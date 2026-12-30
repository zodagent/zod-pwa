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

/** What is chosen now, as the app has it: what the daemon's settings say (`j.models.look`), else this browser's own copy of them (the app keeps one), else the app's default (dark, no wallpaper).
 * { theme: 'dark' | 'light' | 'auto', colour: 'default' | 'custom' | a theme's name, wall: the wallpaper's name }. */
export function lookNow(j, win) {
  const l = j?.models?.look || {}
  const mine = win ? readJson(win, SETTINGS, {}) : {}
  const a = l.appearance || mine.theme
  const c = l.colorTheme || (mine.cTheme && mine.cTheme !== 'zod' ? mine.cTheme : 'default')
  const url = String(l.wallUrl || (win ? readJson(win, 'zod3.wallUrl', '') : '') || mine.wallUrl || '')
  return {
    theme: a === 'light' || a === 'auto' ? a : 'dark',
    colour: c,
    wall: url.startsWith('data:') || url.startsWith('blob:') ? 'Your picture' : nameOf(url),
  }
}

const systemLight = (win) => !!win.matchMedia?.('(prefers-color-scheme: light)').matches

/** The colours [page, text, accent] a look wears: its own, or the custom theme's. */
export function coloursOf(win, look) {
  if (look.colour !== 'default') {
    const c = look.colour === 'custom' ? customOf(win) : readJson(win, SETTINGS, {}).themeKept?.[look.colour]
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
