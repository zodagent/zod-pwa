// The look, set on the splash: the theme (dark, light, the system's, or a colour of one's own) and the wallpaper. The daemon's hub keeps them as the settings the app reads
// (`appearance`, `colorTheme`, `wallUrl`), so what is chosen here is what the app opens with. The splash wears the app's own colours for the theme in use.
import { lookColours } from './lookColours.js'

// the extension's side panel (?panel=1) keeps its own copies (renderCore.js, store)
const keyOf = (win, k) => `zod3.${/[?&]panel=1(&|$)/.test(win.location?.search || '') ? 'panel.' : ''}${k}`
const SETTINGS = 'settings' // this browser's copy of the app's settings: a colour theme of one's own (an object) is kept here, as the app keeps it

const readJson = (win, key, fallback) => {
  try {
    return JSON.parse(win.localStorage.getItem(keyOf(win, key)) ?? 'null') ?? fallback
  } catch {
    return fallback
  }
}
const customOf = (win) => readJson(win, SETTINGS, {}).customTheme || null

const nameOf = (url) => (url ? decodeURIComponent(url.split('/').pop() || '').replace(/\.[a-z]+$/i, '') : '')

/** What the daemon says is chosen. One that has no settings yet answers with the defaults (dark, no colour theme, no wallpaper): that is not a choice, and the app keeps this browser's own look then. */
function chosenLook(said, mine) {
  const none = said.appearance === 'dark' && (said.colorTheme || 'default') === 'default' && !said.wallUrl
  return none && mine.theme ? {} : said
}

/** What is chosen now, as the app has it: what the daemon's settings say (`j.models.look`), else this browser's own copy of them (the app keeps one), else the app's default (dark, no wallpaper).
 * { theme: 'dark' | 'light' | 'auto', colour: 'default' | 'custom' | a theme's name, wall: the wallpaper's name }. */
export function lookNow(j, win) {
  const mine = win ? readJson(win, SETTINGS, {}) : {}
  const l = chosenLook(j?.models?.look || {}, mine)
  const a = l.appearance || mine.theme
  const c = l.colorTheme || (mine.cTheme && mine.cTheme !== 'zod' ? mine.cTheme : 'default')
  const url = String(l.wallUrl || (win ? readJson(win, 'wallUrl', '') : '') || mine.wallUrl || '')
  return {
    theme: a === 'light' || a === 'auto' ? a : 'dark',
    colour: c,
    wall: url.startsWith('data:') || url.startsWith('blob:') ? 'Your picture' : nameOf(url),
  }
}

const systemLight = (win) => !!win.matchMedia?.('(prefers-color-scheme: light)').matches

/** The colours { paper, ink, ac } a look wears, as the app paints it: its own, or its colour theme's. */
export function coloursOf(win, look) {
  const kept =
    look.colour === 'default'
      ? null
      : look.colour === 'custom'
        ? customOf(win)
        : readJson(win, SETTINGS, {}).themeKept?.[look.colour]
  const whole = ['b1', 'b2', 'b3', 'content', 'primary'].every((k) => /^#[0-9a-f]{6}$/i.test(kept?.[k])) // a theme this browser does not have, or a broken one: the app shows its own look too
  return lookColours(look.theme === 'auto' ? (systemLight(win) ? 'light' : 'dark') : look.theme, whole ? kept : null)
}

/** The splash and the setup panel in these colours at once. */
export function showLook(win, look) {
  const { paper, ink, ac } = coloursOf(win, look)
  const root = win.document.documentElement.style
  root.setProperty('--zp', paper)
  root.setProperty('--zi', ink)
  root.setProperty('--za', ac)
  root.background = paper
  for (const e of [win.document.getElementById('zboot'), win.document.getElementById('zgate')]) if (e) e.dataset.t = '1'
}

/** Whether the page already has colours (the app saved them when it last ran). */
export const hasColours = (win) => !!win.document.documentElement.style.getPropertyValue('--zp')
