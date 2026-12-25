// ── Keep keys and tokens out of logs ─────────────────────────────────────────────────────────────────────────────────────────
// Everything the logger prints or keeps (the console, the ring that get_logs reads back) goes through this first, so a key that was in a
// request, an error message or an object that was logged is shown as ••• and never written down.
/** @type {[RegExp, string][]} */
const PATTERNS = [
  [/\b(sk|rk|pk)-[A-Za-z0-9_-]{16,}/g, '$1-•••'], // provider keys (sk-..., sk-ant-...)
  [/\b(ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{20,}/g, '$1_•••'],
  [/\bxox[abprs]-[A-Za-z0-9-]{10,}/g, 'xox•-•••'],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, 'AIza•••'],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/gi, '$1 •••'],
  [/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, 'jwt.•••'],
  // "apiKey": "...", token=..., password: ... (a JSON field, a query string or a header line)
  [
    /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|token|secret|password|passwd|x-api-key)["']?\s*[:=]\s*["']?)[^"'\s,&}]{6,}/gi,
    '$1•••',
  ],
]

/** The text with every key-shaped or secret-named value replaced. Non-strings pass through. */
export function redact(text) {
  if (typeof text !== 'string' || text.length < 8) return text
  let out = text
  for (const [re, to] of PATTERNS) out = out.replace(re, to)
  return out
}
