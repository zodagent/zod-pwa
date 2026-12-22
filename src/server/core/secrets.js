// ── What counts as a secret ────────────────────────────────────────────────────────────────────────────────────────────────────
// One rule for the whole app: a setting or a credential whose NAME looks like a key/token/password, or whose VALUE looks like one (a provider
// key, a GitHub token, a bearer header, a JWT), lives in <data>/private (core/settings.js) and never in the workspace or the state folder that
// a backup takes. The backup scans for the same patterns (backup/state.js) and refuses anything that slipped through.
export const SECRET_KEY =
  /(?:^|[_-])(?:password|passwd|secret|token|api[_-]?key|authorization|credential|private[_-]?key|ssn|card[_-]?number)$|(?:^|[_-])(?:apiKey|accessToken|refreshToken|authToken|llmApiKey|apiServerKey)$|[a-z][a-z0-9]*(?:Token|Secret|Password|ApiKey)$/i
export const SECRET_VALUE =
  /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|Bearer\s+[A-Za-z0-9._~+/-]{16,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})/g

const looksSecret = (text) => text.search(SECRET_VALUE) >= 0

/** Whether a setting called `key` holding `value` (any depth) is a secret. */
export function isSecret(key, value, depth = 0) {
  if (SECRET_KEY.test(String(key))) return true
  if (typeof value === 'string') return looksSecret(value)
  if (depth > 8 || value === null || typeof value !== 'object') return false
  return Object.entries(value).some(([k, v]) => isSecret(k, v, depth + 1))
}
