// The model rows of the setup screen, for what is not set: the provider (a preset or any OpenAI-compatible address), its key, and a model picked from a list you can search. Same design as
// the rest of the panel: lines to type on, words as buttons. gatePanel.js puts them in the rows; splashGate.js says what they do.
import { dress } from './gateField.js'
import { el } from './gatePanel.js'

const PRESETS = [
  ['OpenRouter', 'https://openrouter.ai/api/v1'],
  ['OpenAI', 'https://api.openai.com/v1'],
  ['Ollama', 'http://localhost:11434/v1'],
  ['LM Studio', 'http://localhost:1234/v1'],
]
const SHOWN = 8 // matches shown at once

const input = (doc, placeholder, label, type = 'text', kind = type === 'password' ? 'key' : 'search') => {
  const i = el(doc, 'input', { type, placeholder, autocomplete: 'off', spellcheck: false })
  i.setAttribute('aria-label', label)
  return dress(doc.defaultView, i, kind)
}

/** The provider: its presets as words, its address, its key (a local one needs none), and Connect. `on.saveProvider({ base, key }, clear)` does it. */
export function providerForm(win, on) {
  const doc = win.document
  const base = input(doc, 'Provider address, https://openrouter.ai/api/v1', 'Provider address', 'text', 'address')
  const key = input(doc, 'API key: paste it, then Enter (a local provider needs none)', 'Provider key', 'password')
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
