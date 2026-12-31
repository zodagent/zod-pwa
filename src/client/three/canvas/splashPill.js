// The pill on the splash's picture: "Use this wallpaper", dark or light. It is there only once the full picture has loaded (index.html says so with
// `zod:splash-wall` and keeps its address in __zwall). Pressing a side sets the picture as the wallpaper and makes its theme the way the theme panel does:
// the decision model is asked what the picture's colours evoke, once, when it is pressed. With no decision model only the wallpaper is set, and the pill says so.

import { sync } from './settingsSync.js'
import { G } from './shared.js'
import { setWall, wall } from './wallpaper.js'

// It is drawn as the app draws what sits on the wallpaper: a notch of the page's own colour in the picture's edge (as the message box and the chat's name
// have), flat, with plain words in it; what can be pressed is in the accent and underlined under the pointer or the keyboard.
const CSS = `
.zpill{position:absolute;left:50%;bottom:-1px;transform:translateX(-50%);display:flex;align-items:baseline;gap:18px;max-width:calc(100% - 80px);box-sizing:border-box;padding:13px 24px 8px;border-radius:18px 18px 0 0;background:var(--zp,#1d1c1b);color:color-mix(in srgb,var(--zi,#f4f2ec) 60%,transparent);font:400 13px/1.4 Inter,Arial,sans-serif;white-space:nowrap;animation:zfade .4s ease both}
.zpill:before,.zpill:after{content:"";position:absolute;bottom:0;width:18px;height:18px}
.zpill:before{right:calc(100% - 1px);background:radial-gradient(circle at 0 0,transparent 17.5px,var(--zp,#1d1c1b) 18px)}
.zpill:after{left:calc(100% - 1px);background:radial-gradient(circle at 100% 0,transparent 17.5px,var(--zp,#1d1c1b) 18px)}
.zpill button{border:0;padding:2px 0;background:none;color:var(--za,#e8b84a);font:inherit;font-weight:500;cursor:pointer}
.zpill button:hover,.zpill button:focus-visible{color:var(--zi,#f4f2ec);text-decoration:underline;text-underline-offset:4px;outline:none}`

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const idle = async (busy, tries) => {
  for (let i = 0; i < tries && busy(); i++) await wait(200)
}

/** Set the picture, then its theme. Resolves what the pill says. `say` tells of the steps on the way. */
export async function usePicture(url, mode, say, { settle = idle } = {}) {
  say('Setting the wallpaper…')
  await settle(() => G.LIVE && sync.at === null, 150) // the saved settings arrive first: they would undo a choice made before them
  await setWall(url, true)
  await settle(() => wall.loading || wall.pending, 150) // (another picture was loading: this one waited its turn)
  if (wall.url !== url) return { ok: false, text: 'That wallpaper did not load. Try again.' }
  say('Making its theme…')
  const picture = G.pictureColours()
  const j = picture ? await G.askColours('my wallpaper', picture) : { ok: false }
  if (j.ok && G.themeFromColors('my wallpaper', { ...j, mode }, []))
    return { ok: true, text: `Wallpaper and ${mode} theme set` }
  return { ok: true, text: 'Wallpaper set. Its theme needs a decision model.' }
}

function mount(url) {
  const box = document.querySelector('#zboot .zp')
  if (!box || box.querySelector('.zpill')) return
  const add = (tag, props, ...kids) => {
    const n = Object.assign(document.createElement(tag), props)
    n.append(...kids)
    return n
  }
  const label = add('span', { textContent: 'Use this wallpaper' })
  label.setAttribute('role', 'status')
  const pill = add('div', { className: 'zpill' }, add('style', { textContent: CSS }), label)
  const buttons = ['dark', 'light'].map((mode) => {
    const b = add('button', { type: 'button' }, mode === 'dark' ? 'Dark' : 'Light')
    b.setAttribute('aria-label', `Use this wallpaper with a ${mode} theme`)
    b.onclick = async () => {
      const say = (text) => {
        label.textContent = text
        for (const x of buttons) x.style.display = 'none'
      }
      const r = await usePicture(url, mode, say).catch(() => ({ ok: false, text: 'That did not work. Try again.' }))
      say(r.text)
      if (r.ok) return
      for (const x of buttons) x.style.display = ''
    }
    return b
  })
  pill.append(...buttons)
  pill.addEventListener('keydown', (e) => e.stopPropagation()) // the app's shortcuts and the splash's Enter listen on the window
  box.append(pill)
}

// only the first splash: the one that comes back when the daemon is lost has nothing to save a choice in
if (window.__zwall) mount(window.__zwall)
else addEventListener('zod:splash-wall', () => mount(window.__zwall), { once: true })
