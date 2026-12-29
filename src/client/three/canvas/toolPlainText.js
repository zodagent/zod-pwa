// The words of an opened step, as plain text (pure: no drawing, so it can be tested): what it was given and what came back.

export const clip = (v, n) => {
  const s = String(v == null ? '' : v)
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
const human = (k) =>
  String(k)
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase()

/** The input as one short line of "label value" pairs, leaving out what the step's own sentence already says. */
export function givenLine(a, said = '') {
  if (!a || typeof a !== 'object') return ''
  const skip = new Set(['op', 'tool', 'steps', 'code', 'script', 'content', 'body', 'text', 'note'])
  const parts = []
  for (const [k, v] of Object.entries(a)) {
    if (skip.has(k) || v == null || v === '' || typeof v === 'object') continue
    const val = clip(v, 48)
    if (said.includes(val)) continue
    parts.push(`${human(k)} ${typeof v === 'string' ? val : String(v)}`)
    if (parts.length >= 3) break
  }
  return parts.join('  ·  ')
}

const SAYS = ['error', 'message', 'summary', 'result', 'output', 'text', 'title', 'value', 'status']
/** What came back, as plain text: a message if it has one, else a few of its facts ("ok · 14 files"), else the text itself. */
export function resultText(raw, parsed) {
  if (parsed && typeof parsed === 'object') {
    for (const k of SAYS) if (typeof parsed[k] === 'string' && parsed[k].trim()) return parsed[k].trim()
    const facts = Object.entries(parsed)
      .filter(([, v]) => v != null && typeof v !== 'object')
      .slice(0, 4)
      .map(([k, v]) => (v === true ? human(k) : v === false ? `not ${human(k)}` : `${human(k)} ${clip(v, 40)}`))
    if (facts.length) return facts.join('  ·  ')
    const lists = Object.entries(parsed).filter(([, v]) => Array.isArray(v))
    if (lists.length) return lists.map(([k, v]) => `${v.length} ${human(k)}`).join('  ·  ')
  }
  const t = String(raw == null ? '' : raw).trim()
  return t === '(done)' || !t ? 'Done' : t
}

/** What a web page or a search answered, in one line: the page's title and its first words, or how many results and the first. */
export function gistOf(raw, parsed) {
  if (parsed && typeof parsed === 'object') {
    const list = Array.isArray(parsed.results) ? parsed.results : Array.isArray(parsed) ? parsed : null
    if (list?.length)
      return `${list.length} ${list.length === 1 ? 'result' : 'results'}  ·  ${clip(list[0]?.title || list[0]?.name || list[0]?.url || '', 90)}`
    const body = String(parsed.text || parsed.content || parsed.snippet || parsed.body || '').trim()
    if (parsed.title || body) return clip([parsed.title, body].filter(Boolean).join('  ·  '), 140)
  }
  return clip(raw, 140)
}
