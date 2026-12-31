// The splash wears the theme chosen in Settings, from the first frame: the colours the app keeps for it (splashOf), the script in index.html that reads them before
// anything is drawn, and the gate that sets them again once the daemon has answered (gateLook.js). All three must give the same colours, or the splash flashes.
import { describe, expect, test } from 'bun:test'
import { coloursOf, lookNow } from '../../src/client/three/gateLook.js'
import { lookColours, splashOf } from '../../src/client/three/lookColours.js'

const html = await Bun.file(new URL('../../src/client/three/index.html', import.meta.url)).text()
const early = /<script>(try\{var sp=.*?)<\/script>/.exec(html)?.[1] || ''

const FOREST = {
  mode: 'dark',
  b1: '#0c1a14',
  b2: '#12261d',
  b3: '#1a3428',
  content: '#dfeee6',
  primary: '#4fd08a',
}
const LILAC = { mode: 'light', b1: '#f3e9f7', b2: '#e4d0ec', b3: '#d2b3de', content: '#2a1230', primary: '#9b30c0' }
const NAME = 'calm forest at night'

const windowOf = (kept, { light = false, search = '' } = {}) => ({
  location: { search },
  localStorage: { getItem: (k) => (k in kept ? JSON.stringify(kept[k]) : null) },
  matchMedia: (q) => ({ matches: /light/.test(q) === light }),
})

/** What the page wears on its first frame. */
function firstFrame(win) {
  const worn = {}
  const style = { setProperty: (k, v) => (worn[k] = v) }
  new Function('localStorage', 'location', 'document', 'matchMedia', early)(
    win.localStorage,
    win.location,
    { documentElement: { style } },
    win.matchMedia,
  )
  return worn['--zp'] ? { paper: worn['--zp'], ink: worn['--zi'], ac: worn['--za'] } : null
}

describe('splash look', () => {
  test('the first frame, the look the daemon confirms and the app are the same colours', () => {
    const cases = [
      [{ theme: 'dark', cTheme: 'zod' }, null],
      [{ theme: 'light', cTheme: 'zod' }, null],
      [{ theme: 'light', cTheme: NAME, themeKept: { [NAME]: FOREST } }, FOREST],
      [{ theme: 'dark', cTheme: 'custom', customTheme: LILAC }, LILAC],
    ]
    for (const [settings, pal] of cases)
      for (const light of [true, false]) {
        const app = lookColours(settings.theme, pal)
        const win = windowOf(
          { 'zod3.settings': settings, 'zod3.splash': splashOf(settings.theme, pal, 'dark') },
          { light },
        )
        const look = { appearance: settings.theme, colorTheme: settings.cTheme === 'zod' ? 'default' : settings.cTheme }
        expect(firstFrame(win)).toEqual(app)
        expect(coloursOf(win, lookNow({ models: { look } }, win))).toEqual(app)
      }
  })

  test("a daemon with nothing chosen (all defaults) does not undo this browser's theme; a chosen look does", () => {
    const win = windowOf({ 'zod3.settings': { theme: 'light', cTheme: 'zod' } })
    const look = (o) =>
      lookNow({ models: { look: { appearance: 'dark', colorTheme: 'default', wallUrl: '', ...o } } }, win)
    expect(look({}).theme).toBe('light')
    expect(look({ wallUrl: 'https://x.test/a.jpg' }).theme).toBe('dark')
    expect(look({ appearance: 'auto' }).theme).toBe('auto')
  })

  test('Auto follows the system even when it changed while the page was closed', () => {
    const kept = { 'zod3.splash': splashOf('auto', null, 'dark'), 'zod3.settings': { theme: 'auto' } }
    for (const light of [true, false]) {
      const win = windowOf(kept, { light })
      expect(firstFrame(win)).toEqual(lookColours(light ? 'light' : 'dark'))
      expect(coloursOf(win, lookNow(null, win))).toEqual(lookColours(light ? 'light' : 'dark'))
    }
  })

  test('the side panel reads its own copy', () => {
    const kept = { 'zod3.splash': splashOf('dark', null, 'dark'), 'zod3.panel.splash': splashOf('light', null, 'dark') }
    expect(firstFrame(windowOf(kept, { search: '?panel=1' }))).toEqual(lookColours('light'))
    expect(firstFrame(windowOf(kept))).toEqual(lookColours('dark'))
  })

  test("a colour theme this browser does not have, or a broken one, falls back to the app's own look", () => {
    const win = windowOf({ 'zod3.settings': { customTheme: { mode: 'dark' } } })
    for (const colour of ['custom', NAME])
      expect(coloursOf(win, { theme: 'light', colour })).toEqual(lookColours('light'))
  })

  test("before the app has ever run the splash is the app's default (dark), whatever the system says", () => {
    expect(firstFrame(windowOf({}, { light: true }))).toBeNull()
    expect(html).not.toContain('prefers-color-scheme:light){html')
  })
})
