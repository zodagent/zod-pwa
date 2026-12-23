// Skills, agents and the files of the work folder for the `@` list in the message box: asked of the page's own /api/mentions as you type (latest answer wins), kept per query.
import { dirty, folderNow } from './appState.js'

const got = new Map() // query -> items

/** What the last answer for this query holds (asks again in the background; the list redraws when it arrives). */
export function mentionItems(q) {
  const key = `${folderNow()}\n${q}` // the files are the chat's folder's
  if (!got.has(key)) {
    got.set(key, [])
    fetch(`/api/mentions?q=${encodeURIComponent(q)}&folder=${encodeURIComponent(folderNow())}`)
      .then((r) => r.json())
      .then((j) => {
        got.set(key, j.items || [])
        dirty()
      })
      .catch(() => got.delete(key))
    if (got.size > 40) got.delete(got.keys().next().value)
  }
  return got.get(key)
}
