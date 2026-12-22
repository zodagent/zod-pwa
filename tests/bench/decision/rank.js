// A ranking by words: how a plain phrasing finds a capability in a list, with no model. A capability is found by what its id and its summary say, so
// this is what makes the summary worth writing in the words a person uses. The same list is shown to a real model by tests/bench/decision/tools.mjs.
const STOP = new Set(
  'a an the i me my we us you your it is are was be do does did to of for in on at by up off with and or not no this that these those what which who how can could would should please now then there here from into about as if so just also'.split(
    /\s+/,
  ),
)
// a light stem: plural, -ing, -ed and -er endings, so "connectors" meets "connector" and "backed" meets "back"
const stem = (w) =>
  w
    .replace(/(ies)$/, 'y')
    .replace(/(ing|ed|er|es|s)$/, '')
    .replace(/(.)\1$/, '$1')
const words = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem)
    .filter((w) => w.length > 1)

/** Rank `caps` ({ id, summary }) for a phrasing: best first. Words in the summary count; a word in the id counts a little more. */
export function rank(say, caps) {
  const docs = caps.map((c) => ({
    c,
    sum: new Set(words(c.summary)),
    id: new Set(words(c.id.replace(/[._]/g, ' '))),
  }))
  const df = new Map()
  for (const d of docs) for (const w of new Set([...d.sum, ...d.id])) df.set(w, (df.get(w) || 0) + 1)
  const idf = (w) => Math.log(1 + docs.length / (df.get(w) || 1))
  const q = [...new Set(words(say))]
  return docs
    .map((d) => ({
      id: d.c.id,
      score: q.reduce((s, w) => s + (d.sum.has(w) ? idf(w) : 0) + (d.id.has(w) ? 1.5 * idf(w) : 0), 0),
    }))
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
}
