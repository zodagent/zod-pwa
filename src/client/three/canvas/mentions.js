// Skills, agents and the files of the work folder for the `@` list in the message box: asked of the page's own /api/mentions as you type (latest answer wins), kept per query.
import { dirty } from './appState.js'

const got = new Map() // query -> items

/** What the last answer for this query holds (asks again in the background; the list redraws when it arrives). */
export function mentionItems(q) {
  if (!got.has(q)) {
    got.set(q, [])
    fetch(`/api/mentions?q=${encodeURIComponent(q)}`)
      .then((r) => r.json())
      .then((j) => {
        got.set(q, j.items || [])
        dirty()
      })
      .catch(() => got.delete(q))
    if (got.size > 40) got.delete(got.keys().next().value)
  }
  return got.get(q)
}
