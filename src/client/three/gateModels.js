// The model rows of the setup screen, for what is not set: the provider (a preset or any OpenAI-compatible address), its key, and a model picked from a list you can search. Same design as
// the rest of the panel: lines to type on, words as buttons. gatePanel.js puts them in the rows; splashGate.js says what they do.
import { el } from './gatePanel.js'

const PRESETS = [
  ['OpenRouter', 'https://openrouter.ai/api/v1'],
  ['OpenAI', 'https://api.openai.com/v1'],
  ['Ollama', 'http://localhost:11434/v1'],
  ['LM Studio', 'http://localhost:1234/v1'],
]
const SHOWN = 8 // matches shown at once

const input = (doc, placeholder, label, type = 'text') => {
  const i = el(doc, 'input', { type, placeholder, autocomplete: 'off', spellcheck: false })
  i.setAttribute('aria-label', label)
  return i
}

/** The provider: its presets as words, its address, its key (a local one needs none), and Connect. `on.saveProvider({ base, key }, clear)` does it. */
export function providerForm(win, on) {
  const doc = win.document
  const base = input(doc, 'Provider address, https://openrouter.ai/api/v1', 'Provider address')
  const key = input(doc, 'Its key, then Enter (a local one needs none)', 'Provider key', 'password')
  key.autocomplete = 'off'
  const presets = el(
    doc,
    'div',
    { className: 'zc' },
    ...PRESETS.map(([name, url]) =>
      el(doc, 'button', {
        type: 'button',
        textContent: name,
        onclick: () => {
          base.value = url
          key.focus()
        },
      }),
    ),
  )
  const connect = el(doc, 'button', { type: 'submit', textContent: 'Connect ↵' })
  const form = el(doc, 'form', { className: 'zc zcol', noValidate: true }, base, key, connect)
  form.onsubmit = (e) => {
    e.preventDefault()
    if (key.value.trim() || base.value.trim())
      on.saveProvider({ base: base.value.trim(), key: key.value.trim() }, () => (key.value = ''))
  }
  return el(doc, 'div', { className: 'zblock' }, presets, form)
}

/** "Change": opens a search over the provider's models (`on.models(kind)` lists them); a press, or Enter on the top match (or a typed name), picks one (`on.pickModel(kind, id)`). */
export function modelPicker(win, kind, on, openNow = false) {
  const doc = win.document
  const box = el(doc, 'div', { className: 'zblock', hidden: true })
  const toggle = el(doc, 'button', { type: 'button', textContent: 'Change' })
  let list = null
  const draw = (q, search, listEl) => {
    const w = q.trim().toLowerCase()
    const hits = (list || []).filter((m) => !w || m.toLowerCase().includes(w))
    const rows = hits
      .slice(0, SHOWN)
      .map((m) => el(doc, 'button', { type: 'button', textContent: m, onclick: () => on.pickModel(kind, m) }))
    if (w && !hits.includes(q.trim()))
      rows.push(
        el(doc, 'button', {
          type: 'button',
          textContent: `Use “${q.trim()}”`,
          onclick: () => on.pickModel(kind, q.trim()),
        }),
      )
    listEl.replaceChildren(...rows)
    const more = hits.length - SHOWN
    search.title = more > 0 ? `${more} more: type to narrow` : ''
  }
  const open = async (_e, auto = false) => {
    box.hidden = auto ? false : !box.hidden
    if (box.hidden) return
    const search = input(doc, 'Search models, then Enter', 'Search models')
    const listEl = el(doc, 'div', { className: 'zlist' })
    const form = el(doc, 'form', { className: 'zc', noValidate: true }, search)
    form.onsubmit = (e) => {
      e.preventDefault()
      const top = (list || []).filter((m) => m.toLowerCase().includes(search.value.trim().toLowerCase()))[0]
      const pick = top && search.value.trim() ? top : search.value.trim()
      if (pick) on.pickModel(kind, pick)
    }
    search.oninput = () => draw(search.value, search, listEl)
    box.replaceChildren(form, listEl)
    if (!auto) search.focus()
    list = await on.models(kind)
    draw(search.value, search, listEl)
  }
  toggle.onclick = open
  if (openNow) void open(null, true) // not chosen yet: the search is open already
  return { toggle, box }
}

const PAGE = 12

/** "Browse": the library's pictures, a page at a time as small thumbnails; pressing one makes it the wallpaper (`on.wallPage(offset, limit)` lists, `on.pickWall(url)` sets). */
export function wallBrowser(win, on) {
  const doc = win.document
  const box = el(doc, 'div', { className: 'zblock', hidden: true })
  const toggle = el(doc, 'button', { type: 'button', textContent: 'Browse' })
  let offset = 0
  let grid = null
  const more = async () => {
    const { items, total } = await on.wallPage(offset, PAGE)
    offset += items.length
    for (const it of items) {
      const img = el(doc, 'img', { src: it.thumb || it.url, alt: '', loading: 'lazy' })
      img.className = 'zthumb'
      grid.append(el(doc, 'button', { type: 'button', className: 'zthumbb', onclick: () => on.pickWall(it.url) }, img))
    }
    next.hidden = offset >= total || !items.length
  }
  const next = el(doc, 'button', { type: 'button', textContent: 'More', onclick: () => void more() })
  toggle.onclick = () => {
    box.hidden = !box.hidden
    if (box.hidden || grid) return
    grid = el(doc, 'div', { className: 'zthumbs' })
    box.replaceChildren(grid, el(doc, 'div', { className: 'zc' }, next))
    void more()
  }
  return { toggle, box }
}

const TRY = [
  'warm sunset over a quiet desert',
  'calm forest at night',
  'deep ocean at midnight',
  'neon pink city lights',
  'soft paper in morning light',
  'autumn leaves and coffee',
  'icy blue winter morning',
  'electric purple galaxy',
  'fresh mint and lemon summer',
  'ember and ash',
  'rose garden at dusk',
  'aurora over a frozen lake',
  'cherry blossom spring',
  'tropical lagoon',
  'cream and terracotta',
  'mono ink',
]

/** The theme, the way Settings makes one: a line to name it (a colour or a mood), the wallpaper's colours as a strip to press, the app's own looks as tiles, and phrases to try.
 * `on.colour(text, clear)` makes the theme, `on.theme(id)` picks a look of the app, `on.wallPalette()` reads the wallpaper's colours. */
export function themeBox(win, s, on) {
  const doc = win.document
  const one = input(doc, 'Name a colour or a mood, then Enter', 'Name the theme')
  one.className = 'zname'
  const form = el(doc, 'form', { className: 'zc', noValidate: true }, one)
  form.onsubmit = (e) => {
    e.preventDefault()
    if (one.value.trim()) on.colour(one.value.trim(), () => (one.value = ''))
  }
  const strip = el(doc, 'div', { className: 'zstrip' })
  const dots = el(doc, 'div', { className: 'zdots2' })
  const from = el(doc, 'div', {}, strip, dots)
  const own = el(doc, 'div', { className: 'zsw', hidden: true })
  for (const c of s.choices) {
    const b = el(doc, 'button', { type: 'button', title: c.label, className: c.on ? 'zswb on' : 'zswb' })
    b.style.background = c.bg
    b.style.color = c.fg
    const row = el(doc, 'span', {})
    for (const d of c.dots) {
      const i = el(doc, 'i', {})
      i.style.background = d
      row.append(i)
    }
    b.append(el(doc, 'span', { textContent: c.label }), row)
    b.onclick = () => on.theme(c.id)
    own.append(b)
  }
  const tab = (text, pane, other) => {
    const b = el(doc, 'button', { type: 'button', className: 'ztab', textContent: text })
    b.onclick = () => {
      pane.hidden = false
      other.hidden = true
      for (const t of b.parentElement.children) t.classList.toggle('on', t === b)
    }
    return b
  }
  const tabs = el(doc, 'div', { className: 'zc' }, tab('From the wallpaper', from, own), tab('Zod’s own', own, from))
  tabs.firstElementChild.classList.add('on')
  const tries = el(doc, 'div', { className: 'ztry' }, el(doc, 'b', { textContent: 'TRY' }))
  for (const t of TRY)
    tries.append(el(doc, 'button', { type: 'button', textContent: t, onclick: () => on.colour(t, () => {}) }))
  const paint = (cols) => {
    for (const c of cols) {
      const b = el(doc, 'button', { type: 'button', title: c.hex })
      b.style.cssText = `flex:${Math.max(0.08, c.share)} 1 0;background:${c.hex}`
      b.onclick = () => on.colour(c.hex, () => {})
      strip.append(b)
      const d = el(doc, 'i', {})
      d.style.background = c.hex
      dots.append(d)
    }
  }
  // the picture may still be loading: ask again a few times before saying its colours cannot be read
  const read = async (left) => {
    const cols = await on.wallPalette()
    if (cols.length) return paint(cols)
    if (left > 0 && win.document.getElementById('zboot')?.isConnected)
      return void win.setTimeout(() => read(left - 1), 1200)
    from.replaceChildren(
      el(doc, 'p', { className: 'zd', textContent: 'This picture’s colours cannot be read: name one above.' }),
    )
  }
  void read(6)
  return el(doc, 'div', { className: 'zblock' }, form, from, own, tabs, tries)
}
