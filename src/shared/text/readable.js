// ── Text a person reads in a one-line preview ─────────────────────────────────────────────────────────────────
// Tool arguments, JSON results and chat messages are stored as the machine wrote them: {"name":"month-end-close"},
// "**October so far:** …", a <div> the chat draws. A list row, a step's label or a notification has
// one short line, so it shows the words, not the markup. Pure: the window and the server both use it.

const clipTo = (s, n) => {
  const t = String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return n && t.length > n ? `${t.slice(0, n).trimEnd()}…` : t
}

function fmt(o, depth = 0) {
  if (o == null) return ''
  if (Array.isArray(o))
    return o.map((x) => (x && typeof x === 'object' ? (depth ? '…' : `(${fmt(x, depth + 1)})`) : String(x))).join(', ')
  if (typeof o === 'object') {
    return Object.entries(o)
      .filter(([, x]) => x !== '' && x != null && !(Array.isArray(x) && !x.length))
      .map(([k, x]) => `${k}: ${x && typeof x === 'object' ? (depth ? '…' : fmt(x, depth + 1)) : String(x)}`)
      .join(depth ? ', ' : ' · ')
  }
  return String(o)
}

// JSON cut short (a stored note ends in "…") cannot be parsed: drop the braces and quotes so it still reads as words
function looseJson(s) {
  return s
    .replace(/…$/, '')
    .replace(/^[[{]\s*/, '')
    .replace(/[\]}]\s*$/, '')
    .replace(/"([\w$.-]+)"\s*:\s*/g, '$1: ')
    .replace(/",\s*(?=[\w$.-]+: )/g, ' · ')
    .replace(/,\s*(?=[\w$.-]+: )/g, ' · ')
    .replace(/\\n/g, ' ')
    .replace(/"/g, '')
}

// {"name":"month-end-close","k":10} → "name: month-end-close · k: 10". Anything that is not JSON comes back as it was.
export function readableArgs(v, max = 160) {
  if (v == null || v === '') return ''
  let o = v
  if (typeof v === 'string') {
    const s = v.trim()
    if (!/^[[{]/.test(s)) return clipTo(s, max)
    try {
      o = JSON.parse(s)
    } catch {
      return clipTo(bare(looseJson(s)), max)
    }
  }
  return clipTo(bare(typeof o === 'object' ? fmt(o) : String(o)), max)
}
// values are often markdown themselves (a routine's instructions): no backticks or heading marks in a one-line label
const bare = (s) =>
  String(s)
    .replace(/`/g, '')
    .replace(/(^|\s)#{1,6}\s/g, '$1')
    .replace(/\\n/g, ' ')

// Markdown / HTML → the plain words, for a preview line: no **, #, code fences, tags or link targets.
export function plainText(s, max = 200) {
  const t = String(s ?? '')
    .replace(/```[\s\S]*?(```|$)/g, ' ') // fenced blocks (the cards and pages the chat draws)
    .replace(/<[^>]+>/g, ' ') // HTML
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links keep their words
    .replace(/^\s*\|(.*)\|\s*$/gm, '$1') // a table row's outer pipes
    .replace(/^[\s:|-]*-{3,}[\s:|-]*$/gm, ' ') // table rules
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+[.)])\s+/gm, '') // headings, quotes, list markers
    .replace(/\*\*|__|~~|`/g, '')
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, '$1$2') // *em*
    .replace(/\s*\|\s*/g, ' · ') // table cells
    .replace(/(\s*·\s*){2,}/g, ' · ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
  return clipTo(t.replace(/^[\s·]+|[\s·]+$/g, ''), max)
}
