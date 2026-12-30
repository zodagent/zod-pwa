// What a request names outright: addresses, file paths and quoted text. A decision model that cannot read a value off a request (the one Zod uses answers choices and yes/no questions, not
// "extract this text") can still CHOOSE among these, and a run that has used none of what the request names has not done what was asked.

const URL_RE = /https?:\/\/[^\s"'<>)\]]+/g
const PATH_RE = /(?:^|[\s("'`])((?:~|\.{1,2})?\/[\w.~@%+-][\w.~@%+/-]*)/g
const QUOTED_RE = /"([^"\n]{2,120})"|'([^'\n]{2,120})'|`([^`\n]{2,120})`/g
const tidy = (s) => String(s).replace(/[.,;:!?)]+$/, '')

/** The addresses, paths and quoted pieces of a request, in the order they appear (at most eight, each once). */
export function namedThings(text) {
  const t = String(text || '')
  const urls = t.match(URL_RE) || []
  const rest = t.replace(URL_RE, ' ')
  const paths = [...rest.matchAll(PATH_RE)].map((m) => m[1])
  const quoted = [...t.matchAll(QUOTED_RE)].map((m) => m[1] || m[2] || m[3])
  const all = [...urls, ...paths, ...quoted].map(tidy).filter((s) => s.length > 1)
  return [...new Set(all)].slice(0, 8)
}

/** Which of the things a request names were never used in what the run did (the gists of its steps). */
export function notYetUsed(request, history) {
  const did = history.map((h) => String(h.gist || '')).join('\n')
  return namedThings(request).filter((x) => !did.includes(x))
}
