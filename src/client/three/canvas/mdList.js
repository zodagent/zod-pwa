// Lists in markdown, with their nesting (pure: no drawing, so it can be tested). A list is the run of lines that start with a bullet (- * •) or a number (1. 1)); a line indented more than
// the one before it is one level deeper, and going back out returns to the level it matches. `inline` turns the item's text into styled runs.
const ITEM = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/

export const isListLine = (line) => ITEM.test(line)

/** The list that starts at line `i`: { block: { t, items, lv, kinds }, next }. `lv[k]` is the level of item k (0 is the outermost), `kinds[k]` is 'ul' or 'ol'; `t` is the first item's kind. */
export function listAt(lines, i, inline) {
  const items = []
  const lv = []
  const kinds = []
  const widths = [] // the indent of each open level
  let next = i
  for (; next < lines.length; next++) {
    const m = ITEM.exec(lines[next])
    if (!m) break
    const indent = m[1].replace(/\t/g, '    ').length
    while (widths.length && indent < widths.at(-1)) widths.pop()
    if (!widths.length || indent > widths.at(-1)) widths.push(indent)
    lv.push(widths.length - 1)
    kinds.push(/\d/.test(m[2]) ? 'ol' : 'ul')
    items.push(inline(m[3]))
  }
  return { block: { t: kinds[0], items, lv, kinds }, next }
}

const STEP = 24 // how far each level steps in

/** How each item of a list block is laid out: [{ ind, ordered, n, dotR, dotColor }]: its indent, whether it is numbered, its number among its siblings, and its bullet (nested ones are smaller and fainter). */
export function listLayout(b) {
  const num = [] // the running number at each level
  return b.items.map((_, k) => {
    const d = b.lv?.[k] || 0
    const ordered = (b.kinds?.[k] || b.t) === 'ol'
    num.length = d + 1
    num[d] = ordered ? (num[d] || 0) + 1 : 0
    return { ind: d * STEP, ordered, n: num[d], dotR: d ? 2 : 2.4, dotColor: d ? '#8c8a84' : '#bdbbb5' }
  })
}
