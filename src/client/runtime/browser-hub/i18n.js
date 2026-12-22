// The window's words in another language: the labels Zod draws, translated once by the linked model and kept in a file in this browser.
// GET  /api/i18n?lang=ar               -> what is already translated ({ ok, lang, dict })
// POST /api/i18n { lang, name, strings } -> translates the ones that are missing (at most 60 labels, each short) and returns them
// Only the window's own labels (a button, a heading) are ever sent, never a chat. Without a linked model nothing is translated and the window stays English.

const CODE = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/
const MAX_STRINGS = 60
const MAX_LEN = 160

/** the model's answer as an object (it may wrap it in a fence or a sentence) */
export function parseDict(text) {
  const s = String(text || '')
  const a = s.indexOf('{')
  const b = s.lastIndexOf('}')
  if (a < 0 || b <= a) return {}
  try {
    const o = JSON.parse(s.slice(a, b + 1))
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {}
  } catch {
    return {}
  }
}

/** only a translation that is a short plain string for one of the labels that were asked for is kept */
export function accept(asked, got) {
  const out = {}
  for (const k of asked) {
    const v = got[k]
    if (typeof v !== 'string') continue
    const t = v.trim()
    if (!t || t.length > k.length * 3 + 40 || /[\n\r]/.test(t)) continue
    out[k] = t
  }
  return out
}

export function createI18n({ files, complete }) {
  /** @type {Promise<unknown>} */
  let chain = Promise.resolve() // one translation at a time: the file is written whole, and the model is asked in turn
  const file = (lang) => `state/i18n/${lang}.json`
  const dictOf = async (lang) => {
    try {
      const d = JSON.parse((await files.read(file(lang))) || '{}')
      return d && typeof d === 'object' && !Array.isArray(d) ? d : {}
    } catch {
      return {}
    }
  }

  async function translate(lang, name, strings) {
    const dict = await dictOf(lang)
    const todo = strings.filter((s) => !(s in dict))
    if (!todo.length) return {}
    const prompt = `Translate these labels of a desktop app into ${name}. Answer with ONLY one JSON object that maps each original label, exactly as given, to its translation. Keep numbers, names, code, file names, emoji, keyboard keys and punctuation such as … as they are. Keep each translation short, like a button or a heading.\n\n${JSON.stringify(todo)}`
    const text = await complete(prompt, {
      system: 'You translate user-interface labels. You output JSON and nothing else.',
      timeoutMs: 60000,
    })
    const got = accept(todo, parseDict(text))
    if (Object.keys(got).length) await files.write(file(lang), JSON.stringify({ ...dict, ...got }))
    return got
  }

  /** the request body of a POST as { lang, name, strings }, or { reason } */
  function readRequest(bodyText) {
    let body
    try {
      body = JSON.parse(bodyText || '{}')
    } catch {
      return { reason: 'bad request' }
    }
    const lang = String(body?.lang || '')
    const name = String(body?.name || '')
      .replace(/[^\p{L} ()-]/gu, '')
      .slice(0, 40)
    const strings = [
      ...new Set((Array.isArray(body?.strings) ? body.strings : []).filter((s) => typeof s === 'string')),
    ]
      .filter((s) => s.length > 0 && s.length <= MAX_LEN && !/[\n\r]/.test(s))
      .slice(0, MAX_STRINGS)
    if (!CODE.test(lang) || !name) return { reason: 'unknown language' }
    return { lang, name, strings }
  }

  return async function i18n(method, search, bodyText) {
    if (method === 'GET') {
      const lang = new URLSearchParams(search).get('lang') || ''
      return CODE.test(lang) ? { ok: true, lang, dict: await dictOf(lang) } : { ok: false, reason: 'unknown language' }
    }
    if (method !== 'POST') return { ok: false, reason: 'method not allowed' }
    const req = readRequest(bodyText)
    if (req.reason) return { ok: false, reason: req.reason }
    if (!req.strings.length) return { ok: true, lang: req.lang, dict: {} }
    const run = chain.then(() => translate(req.lang, req.name, req.strings))
    chain = run.catch(() => {})
    try {
      return { ok: true, lang: req.lang, dict: await run }
    } catch (e) {
      return { ok: false, reason: String(e?.message || e).slice(0, 200) }
    }
  }
}
