// ── The window's labels in the chosen language ─────────────────────────────────────────────────────────────────────────────────────────────
// Every label the canvas draws (a button, a heading, a row) goes through tr(): in English it is itself; in another language it is the kept
// translation, and a label that has none yet is asked for once from the linked model (through the server, which keeps the answer in a file).
// Chats, file names, what the person typed and code are never sent: they are drawn with { raw: 1 } or through the markdown, which tr() never sees.
import { G } from './shared.js'

const dirty = () => G.dirty?.() // (not imported: this file is loaded before the app's state, by the drawing code)

let lang = '', // the code of the language the window is in ('' for English)
  name = '',
  DICT = new Map(),
  failedAt = 0
const asked = new Set(), // labels already asked for in this language (translated or not)
  queue = new Set()
/** @type {ReturnType<typeof setTimeout> | 0} */
let timer = 0
let flying = false

const LETTER = /\p{L}/u
// worth translating: a short label with letters in it; not a path, an address, a time or a number
const worth = (s) => {
  if (s.length < 2 || s.length > 120 || !LETTER.test(s)) return false
  if (/[\n\r]/.test(s) || /^(https?:|\/|~|\.\/)|[\\/]\S*\.\w{1,5}$|@\S+\.\S+/.test(s)) return false
  const digits = (s.match(/\d/g) || []).length
  if (digits / s.length > 0.3) return false
  if (/[֐-ࣿ぀-鿿가-힯฀-๿ऀ-ॿ]/.test(s)) return false // already in a script that is not Latin: it is not English
  return true
}

/** The translation of a label when there is one (no asking: for measuring). */
export function trKnown(s) {
  return lang && typeof s === 'string' ? DICT.get(s) || s : s
}

/** The label in the window's language; a label with no translation yet is asked for and drawn in English until it arrives. */
export function tr(s) {
  if (!lang || typeof s !== 'string') return s
  const t = DICT.get(s)
  if (t) return t
  if (!asked.has(s) && worth(s)) {
    asked.add(s)
    queue.add(s)
    if (!timer) timer = setTimeout(flush, 500)
  }
  return s
}

async function flush() {
  timer = 0
  if (flying || !queue.size || !lang || !G.LIVE?.i18nAsk) return
  if (Date.now() - failedAt < 60_000) {
    queue.clear() // no model, or it failed a moment ago: the window stays in English for now (asked again after a minute)
    asked.clear()
    return
  }
  const code = lang,
    batch = [...queue].slice(0, 50)
  batch.forEach((s) => {
    queue.delete(s)
  })
  flying = true
  try {
    const r = await G.LIVE.i18nAsk(code, name, batch)
    if (code === lang && r?.ok) {
      Object.entries(r.dict || {}).forEach(([k, v]) => {
        DICT.set(k, v)
      })
      dirty()
    } else if (!r?.ok) failedAt = Date.now()
  } catch (_e) {
    failedAt = Date.now()
  }
  flying = false
  if (queue.size && !timer) timer = setTimeout(flush, 300)
}

/** The window changes language: '' (or 'en') is English; any other code loads what is kept for it. */
export async function setLanguage(code, englishName) {
  const next = !code || code === 'en' ? '' : code
  if (next === lang) return
  lang = next
  name = englishName || ''
  DICT = new Map()
  asked.clear()
  queue.clear()
  failedAt = 0
  dirty()
  if (!lang || !G.LIVE?.i18n) return
  try {
    const r = await G.LIVE.i18n(lang)
    if (r?.ok && r.lang === lang) {
      DICT = new Map(Object.entries(r.dict || {}))
      dirty()
    }
  } catch (_e) {
    /* offline: English */
  }
}
