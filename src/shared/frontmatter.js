// ── `key: value` lines between two --- lines, then free text ───────────────────────────────────────────────────────────────────
// The small, readable header of a note: a notification is this plus its text. A scalar is written as it is
// (a word, a sentence, a number, true, false); anything that would be read back as something else (the word "true" meant as text, a number
// meant as text, an empty string, a line with a leading space) and any nested value or list is one line of JSON.
const NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/

function show(value) {
  if (typeof value === 'string') {
    const plain =
      value !== '' &&
      value === value.trim() &&
      !/[\n\r]/.test(value) &&
      !/^[{["]/.test(value) &&
      !/^(true|false|null)$/.test(value) &&
      !NUMBER.test(value)
    return plain ? value : JSON.stringify(value)
  }
  return JSON.stringify(value === undefined ? null : value)
}

function read(text) {
  if (text === '' || /^(true|false|null)$/.test(text) || NUMBER.test(text) || /^[{["]/.test(text)) {
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }
  return text
}

/** @param {Record<string, any>} data  @param {string} [body] */
export function toFrontmatter(data, body = '') {
  const lines = Object.entries(data)
    .filter(([k, v]) => v !== undefined && /^[A-Za-z0-9_.$-]+$/.test(k))
    .map(([k, v]) => `${k}: ${show(v)}`)
  return `---\n${lines.join('\n')}\n---\n${body ? `\n${body.replace(/\s+$/, '')}\n` : ''}`
}

/** -> { data, body }; a text with no header has empty data and the whole text as its body. */
export function fromFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n?---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(String(text ?? ''))
  if (!m) return { data: {}, body: String(text ?? '') }
  const data = {}
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':')
    if (i < 1) continue
    data[line.slice(0, i).trim()] = read(line.slice(i + 1).trim())
  }
  return { data, body: m[2].replace(/^\r?\n/, '').replace(/\s+$/, '') }
}
