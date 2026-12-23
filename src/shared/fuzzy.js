// Fuzzy matching for pickers: the typed letters must appear in order in the text. Letters that start the text or a word, and letters that follow each other,
// score more, and shorter texts win a tie. A score of 0 means no match.
export function fuzzyScore(query, text) {
  const q = String(query).toLowerCase().replace(/\s+/g, '')
  const t = String(text).toLowerCase()
  if (!q) return 1
  let qi = 0
  let score = 0
  let last = -2
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] !== q[qi]) continue
    score += 1 + (i === last + 1 ? 2 : 0) + (i === 0 || /[/\-_. ]/.test(t[i - 1]) ? 3 : 0)
    last = i
    qi++
  }
  return qi < q.length ? 0 : Math.max(0.01, score - t.length * 0.01)
}

/** The `n` best matches of `query` among `items` (their text is `text(item)`), best first. */
export function fuzzy(query, items, text = (x) => x, n = 8) {
  return items
    .map((it, i) => [it, fuzzyScore(query, text(it)), i])
    .filter((x) => x[1] > 0)
    .sort((a, b) => b[1] - a[1] || a[2] - b[2])
    .slice(0, n)
    .map((x) => x[0])
}

/** Which letters of `text` the typed `query` matched (the same greedy walk as fuzzyScore): a Set of positions, to highlight them. */
export function fuzzyIdx(query, text) {
  const q = String(query).toLowerCase().replace(/\s+/g, '')
  const t = String(text).toLowerCase()
  const out = new Set()
  let qi = 0
  for (let i = 0; i < t.length && qi < q.length; i++) {
    if (t[i] !== q[qi]) continue
    out.add(i)
    qi++
  }
  return qi < q.length ? new Set() : out
}
