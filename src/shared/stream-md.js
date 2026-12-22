// A reply is drawn again every frame while it streams, and the markdown is read from scratch each time. A marker that has only half arrived reads
// as something else for a moment: "-" is a word until "- " makes it a bullet, "1." is a word until the space, "#" until "# ", "**" is two stars until
// the word after it. Each change moves everything below it, which shows as flicker. So while a reply is still streaming, what is not yet a whole
// marker is held back (not drawn) until the next characters say what it is. A finished reply is drawn whole. Pure.

// a last line that is only the start of a list item, a heading or a quote
const BLOCK_START = /(^|\n)[ \t]*(?:[-*•]|\d{1,3}[.)]?|#{1,3}|>|-{2,}|\*{2,})[ \t]*$/
// a last run of emphasis or code marks with nothing after it yet
const INLINE_START = /(?:\*{1,3}|_{1,2}|`{1,3}|~{1,2})$/

// an opening ** or ` whose partner has not come yet: drawn as two stars or a tick in the text, then it turns into bold or code the moment it closes
const unclosed = (line, mark) => {
  const parts = line.split(mark)
  return parts.length % 2 === 0
    ? line.slice(0, line.lastIndexOf(mark)) + line.slice(line.lastIndexOf(mark) + mark.length)
    : line
}

/** `src` as far as it can be drawn without a half-arrived marker at its end. */
export function settled(src) {
  let t = String(src ?? '')
  const block = BLOCK_START.exec(t)
  if (block) return t.slice(0, block.index + block[1].length)
  const inline = INLINE_START.exec(t)
  if (inline) t = t.slice(0, inline.index)
  // the line being written: an opened but not yet closed ** or ` shows no marker (not inside a fenced code block)
  const at = t.lastIndexOf('\n') + 1
  const fenced = (t.slice(0, at).match(/^```/gm) || []).length % 2 === 1
  if (fenced) return t
  const last = unclosed(unclosed(t.slice(at), '**'), '`')
  return t.slice(0, at) + last
}
