// The bodies of an opened command, script or edit: its text in monospace, a diff, a plan's program and result. Pure helpers (no drawing) that toolPanel.js lays out.
import { codeSegs } from './markdownParser.js'
import { cutColumns } from './wideText.js'

/** Monospace text wrapped to a width, cut to `max` lines with a count of what is hidden. */
export function monoLines(txt, w, max, lim) {
  const out = []
  const per = Math.max(10, Math.floor(w / 7.4))
  for (const ln of String(txt).split('\n')) out.push(...cutColumns(ln, per))
  if (out.length > max) {
    if (lim) lim.cut.n++
    if (!lim?.all) {
      const hidden = out.length - max
      out.length = max
      out.push(`… ${hidden} more line${hidden === 1 ? '' : 's'}`)
    }
  }
  return out
}

/** A value that is JSON (an object, or a string holding an object or list) as the parsed value; anything else is null. */
export const parseJson = (v) => {
  if (v && typeof v === 'object') return v
  if (typeof v !== 'string') return null
  const q = v.trim()
  if (q[0] !== '{' && q[0] !== '[') return null
  try {
    const j = JSON.parse(q)
    return j && typeof j === 'object' ? j : null
  } catch {
    // a result cut short in the middle keeps the pairs that were whole: {"a":["x"],"b":"text… -> a, b
    const got = {}
    for (const m of q.matchAll(/"([\w-]+)":("(?:[^"\\]|\\.)*"|\[[^\]]*\]|-?\d+(?:\.\d+)?|true|false|null)/g))
      try {
        got[m[1]] = JSON.parse(m[2])
      } catch {
        /* a piece that did not parse is left out */
      }
    return Object.keys(got).length ? got : null
  }
}

export const asText = (v) => {
  if (v == null || v === '') return ''
  if (typeof v === 'string') return v
  try {
    return JSON.stringify(v, null, 2)
  } catch {
    return String(v)
  }
}

/** The input as the call's own words: `tool` (which function the agent called) is the title already, so it is left out of the rows. */
export const inputOf = (r) => {
  const a = r.args
  if (!a || typeof a !== 'object' || Array.isArray(a)) return a
  const { tool: _t, ...rest } = a
  return rest
}

/** The lines a write or an edit changes, as a diff: "-" lines for what went, "+" lines for what came, a few untouched lines kept as they are. */
export function diffOf(a, w, lim) {
  if (!a || typeof a !== 'object') return null
  const pick = (...ks) => ks.map((k) => a[k]).find((v) => typeof v === 'string')
  const out = []
  const push = (sign, txt, max = 40) => {
    const lines = String(txt).replace(/\n$/, '').split('\n')
    const per = Math.max(12, Math.floor((w - 40) / 7.4))
    const cap = lim?.all ? lines.length : max
    for (const ln of lines.slice(0, cap))
      for (let i = 0; i < Math.max(1, ln.length); i += per) out.push({ sign, s: ln.slice(i, i + per) })
    if (lines.length > max && lim) lim.cut.n++
    if (lines.length > cap) out.push({ sign: ' ', s: `… ${lines.length - cap} more lines`, dim: true })
  }
  const edits = Array.isArray(a.edits) ? a.edits : [a]
  let any = false
  for (const e of edits) {
    const was =
      e && typeof e === 'object'
        ? typeof e.old_string === 'string'
          ? e.old_string
          : typeof e.oldText === 'string'
            ? e.oldText
            : typeof e.old === 'string'
              ? e.old
              : typeof e.find === 'string'
                ? e.find
                : null
        : null
    const now =
      e && typeof e === 'object'
        ? typeof e.new_string === 'string'
          ? e.new_string
          : typeof e.newText === 'string'
            ? e.newText
            : typeof e.new === 'string'
              ? e.new
              : typeof e.replace === 'string'
                ? e.replace
                : null
        : null
    if (was != null || now != null) {
      if (any) out.push({ sign: ' ', s: '⋯', dim: true })
      if (was) push('-', was)
      if (now) push('+', now)
      any = true
    }
  }
  if (!any) {
    const body = pick('content', 'text', 'data', 'body')
    if (body != null) {
      push('+', body, 30)
      any = true
    }
  }
  return any ? out : null
}

/** One line of a command's output, coloured by what it says. */
export const outColor = (ln, bad) => {
  if (/^\s*(✔|✓|PASS\b|ok\b)/i.test(ln)) return '#6fd08a'
  if (/^\s*(warn(ing)?\b)/i.test(ln)) return '#e0a43a'
  if (/(^\s*(✗|✖|×|FAIL\b|error\b)|\berror:)/i.test(ln) || bad) return '#f0a9a4'
  return '#a3a19b'
}

/** A plan's program as highlighted lines (each a list of [text, colour]), wrapped to the width, cut after `max` lines. */
export function planCode(code, w, max = 60, lim) {
  const per = Math.max(16, Math.floor(w / 7.4))
  const out = []
  for (const ln of String(code || '')
    .replace(/\t/g, '  ')
    .split('\n')) {
    if (out.length >= max) break
    if (ln.length <= per) out.push(codeSegs(ln))
    else
      for (let i = 0; i < ln.length; i += per)
        out.push(codeSegs(`${i ? '    ' : ''}${ln.slice(i, i + per - (i ? 4 : 0))}`))
  }
  const total = String(code || '').split('\n').length
  if (total > 14 && lim) lim.cut.n++
  if (total > max) out.push([[`Show all ${total} lines`, '#7aa7ff']])
  return out
}

/** What a plan answered: ok or the error first, then the value (small JSON or text), the changes it made and what it logged. */
export function planResult(raw, bad, run, w, lim) {
  if (run) return { bad: false, head: 'running', lines: [{ t: 'Waiting for the result…', c: '#6f6d68' }] }
  const j = parseJson(raw),
    lines = []
  const push = (txt, c, max0 = 20) => {
    const every = monoLines(txt, w, 100000),
      max = lim?.all ? every.length : max0
    for (const ln of every.slice(0, max)) lines.push({ t: ln, c })
    if (every.length > max0 && lim) lim.cut.n++
    if (every.length > max) lines.push({ t: `… ${every.length - max} more lines`, c: '#6f6d68' })
  }
  if (!j || typeof j !== 'object') {
    push(asText(raw) || 'No output', bad ? '#f0a9a4' : '#a3a19b')
    return { bad, head: bad ? 'failed' : 'result', lines }
  }
  const failed = bad || j.ok === false
  if (j.error) push(String(j.error), '#f4b4af', 8)
  if (j.value !== undefined && j.value !== null) push(asText(j.value), '#e3e1db', 22)
  for (const c of Array.isArray(j.changes) ? j.changes.slice(0, 8) : [])
    push(
      `${c.ok === false ? '✗' : '✓'} ${c.did || ''}${c.error ? ` — ${c.error}` : ''}`,
      c.ok === false ? '#f0a9a4' : '#6fd08a',
      2,
    )
  for (const l of Array.isArray(j.logs) ? j.logs.slice(0, 6) : []) push(String(l), '#a3a19b', 2)
  if (!lines.length) push(failed ? 'The plan failed.' : 'Done. It returned nothing.', failed ? '#f0a9a4' : '#a3a19b')
  return { bad: failed, head: failed ? 'failed' : 'result', lines }
}
