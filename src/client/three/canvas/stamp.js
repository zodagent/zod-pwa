// How a reply is labelled: the model without its provider ("deepseek-v4.1-flash-1214", not "deepseek/deepseek-v4.1-flash-1214"), and when it was written ("7:33 PM",
// or "Dec 29 · 7:33 PM" on another day). Pure, so it can be tested.

/** The model's own name: what follows the last "/" ("openrouter/free" -> "free" would lose too much, so a short one-word tail after a router keeps its router). */
export function shortModel(name) {
  const s = String(name || '').trim()
  const i = s.lastIndexOf('/')
  if (i < 0) return s
  const tail = s.slice(i + 1)
  return tail.length >= 5 || /\d/.test(tail) ? tail : s // "openrouter/free" stays whole: "free" alone says nothing
}

/** The time of a message, with the date when it was not today. */
export function stampOf(ts, now = Date.now()) {
  if (!ts) return ''
  const d = new Date(ts),
    n = new Date(now),
    time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === n.toDateString()) return time
  const date = d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() === n.getFullYear() ? {} : { year: 'numeric' }),
  })
  return `${date} · ${time}`
}
