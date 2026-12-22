// ── The window's words in another language: the labels Zod draws, translated once by the linked model and kept in a plain file ───────────────
// GET  /api/i18n?lang=ar            → what is already translated ({ ok, lang, dict })
// POST /api/i18n { lang, name, strings } → translates the ones that are missing (at most 60 labels, each short) and returns them
// The labels are the window's own (a button, a heading), never a chat: the page sends nothing else. The result is kept in state/i18n/<lang>.json,
// so a label is translated once and then costs nothing. Without a linked model nothing is translated and the window stays English.

import { statePath } from '../core/data-root.js'
import { readJson, writeJson } from '../core/files.js'
import { appSettings } from '../core/settings.js'
import { completeText } from './complete.js'

const CODE = /^[a-z]{2,3}(-[A-Za-z]{2,4})?$/
const MAX_STRINGS = 60
const MAX_LEN = 160
let chain = Promise.resolve() // one translation at a time: the file is written whole, and the model is asked in turn

const fileOf = (lang) => statePath('i18n', `${lang}.json`)
const dictOf = (lang) => {
  const d = readJson(fileOf(lang), {})
  return d && typeof d === 'object' && !Array.isArray(d) ? d : {}
}

/** the model's answer as an object (it may wrap it in a fence or a sentence) */
export function parseDict(text) {
  const s = String(text || ''),
    a = s.indexOf('{'),
    b = s.lastIndexOf('}')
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

async function translate(lang, name, strings, settings, completeImpl) {
  const dict = dictOf(lang),
    todo = strings.filter((s) => !(s in dict))
  if (!todo.length) return { dict: {}, added: 0 }
  const prompt = `Translate these labels of a desktop app into ${name}. Answer with ONLY one JSON object that maps each original label, exactly as given, to its translation. Keep numbers, names, code, file names, emoji, keyboard keys and punctuation such as … as they are. Keep each translation short, like a button or a heading.\n\n${JSON.stringify(todo)}`
  const text = await completeImpl(prompt, {
    system: 'You translate user-interface labels. You output JSON and nothing else.',
    settings,
    timeoutMs: 60000,
    readOnly: true,
  })
  const got = accept(todo, parseDict(text))
  if (Object.keys(got).length) writeJson(fileOf(lang), { ...dict, ...got })
  return { dict: got, added: Object.keys(got).length }
}

export async function i18nAnswer(req, settings = appSettings(), completeImpl = completeText) {
  const url = new URL(req.url)
  if (req.method === 'GET') {
    const lang = url.searchParams.get('lang') || ''
    if (!CODE.test(lang)) return { ok: false, reason: 'unknown language' }
    return { ok: true, lang, dict: dictOf(lang) }
  }
  if (req.method !== 'POST') return { ok: false, reason: 'method not allowed' }
  let body
  try {
    body = await req.json()
  } catch {
    return { ok: false, reason: 'bad request' }
  }
  const lang = String(body?.lang || ''),
    name = String(body?.name || '')
      .replace(/[^\p{L} ()-]/gu, '')
      .slice(0, 40),
    strings = [...new Set((Array.isArray(body?.strings) ? body.strings : []).filter((s) => typeof s === 'string'))]
      .filter((s) => s.length > 0 && s.length <= MAX_LEN && !/[\n\r]/.test(s))
      .slice(0, MAX_STRINGS)
  if (!CODE.test(lang) || !name) return { ok: false, reason: 'unknown language' }
  if (!strings.length) return { ok: true, lang, dict: {} }
  const run = chain.then(() => translate(lang, name, strings, settings, completeImpl))
  chain = run.catch(() => {})
  try {
    const r = await run
    return { ok: true, lang, dict: r.dict }
  } catch (e) {
    return { ok: false, reason: String(e?.message || e).slice(0, 200) }
  }
}
