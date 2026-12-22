// What a backup refuses to carry: credentials. The rules for what is a secret are in core/secrets.js (the same ones that put a setting
// in private/); this adds the scrub of records and the scan that refuses a file with a credential in it.
import { SECRET_KEY, SECRET_VALUE } from '../core/secrets.js'

const SECRET_ASSIGNMENT =
  /\b(?:api[_-]?key|apiKey|access[_-]?token|accessToken|refresh[_-]?token|refreshToken|auth[_-]?token|authToken|password|passwd|secret|authorization|credential|private[_-]?key|llmApiKey|apiServerKey)\b\s*[:=]\s*["']?[^\s"',;]{8,}/i
const CREDENTIAL_KEY = SECRET_KEY

export function withoutSecrets(value, depth = 0) {
  if (value === null || typeof value !== 'object')
    return typeof value === 'string' ? value.replace(SECRET_VALUE, '[redacted]') : value
  if (depth > 8) throw new Error('backup data is nested too deeply to scrub safely')
  if (Array.isArray(value)) return value.map((x) => withoutSecrets(x, depth + 1)).filter((x) => x !== undefined)
  const out = {}
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEY.test(k)) continue
    const kept = withoutSecrets(v, depth + 1)
    if (kept !== undefined) out[k] = kept
  }
  return out
}

// a value that says it is not a real key (a public demo key in a URL, "YOUR_API_KEY", a template) is not a credential
const PLACEHOLDER = /^["']?(?:demo|test|example|sample|dummy|placeholder|your|change-?me|x{3,}|<|\$\{|\{\{)/i
// A value that is only a name or code — cap.secret, process.env.API_KEY, clean(settings.llmApiKey), Buffer.alloc(32 — is source text,
// a property read or a call, not a key: a credential is a quoted literal or a long unquoted token.
const REFERENCE = /^(?:[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*|\([\w$.,()'"]*\)?)+|true|false|null|undefined)$/
// A key-shaped token that names itself a fixture — sk-fake-…, sk-test-…, from this app's own tests — is not a credential.
// The name is what makes it a fixture: a token that says fake/test right after the prefix is not a real key, even truncated.
const FIXTURE_TOKEN = /^(?:sk|gh[pousr]|xox[abp]|AKIA)[_-]?(?:fake|test|dummy|example|sample)(?:[_-]|$)/i
const isFixture = (token) => FIXTURE_TOKEN.test(token)
const secretTokens = (text) => {
  SECRET_VALUE.lastIndex = 0
  const found = text.match(SECRET_VALUE) || []
  return found.filter((t) => !isFixture(t))
}
const isCredential = (text) => {
  if (secretTokens(text).length) return true
  const found = SECRET_ASSIGNMENT.exec(text)
  if (!found) return false
  // quotes, backticks and backslashes in a record are escaping (markdown, JSON), never part of a key: strip them to see the bare token
  const value = found[0].replace(/^[^:=]*[:=]\s*/, '').replace(/["'`\\]/g, '')
  return !PLACEHOLDER.test(value) && !REFERENCE.test(value) && !isFixture(value)
}
// where in the backup it is, without the value: the last few parts of the path
const where = (path) => path.split('.').slice(-4).join('.')

/** True when this text holds a credential (the rule assertNoCredentials applies): a file like that is left out of a backup, not the whole backup. */
export function holdsCredential(text) {
  try {
    assertNoCredentials(String(text ?? ''), 'file')
    return false
  } catch {
    return true
  }
}

export function assertNoCredentials(value, label = 'backup') {
  const seen = new Set()
  const walk = (item, path, depth) => {
    if (depth > 30) throw new Error(`${label} refused: it is nested too deeply to scan for credentials`)
    if (seen.has(item)) return
    if (typeof item === 'string') {
      if (isCredential(item))
        throw new Error(`${label} refused: it contains a prohibited credential (in ${where(path)})`)
      // Several backup sections carry JSON as text (state files and Pi records). Scan the parsed fields too,
      // otherwise a secret-named field inside serialized JSON would evade the object-key check.
      const trimmed = item.trim()
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        let parsed
        try {
          parsed = JSON.parse(item)
        } catch {
          return
        }
        walk(parsed, path, depth + 1)
      }
      return
    }
    if (!item || typeof item !== 'object') return
    seen.add(item)
    for (const [key, child] of Object.entries(item)) {
      if (CREDENTIAL_KEY.test(key))
        throw new Error(`${label} refused: it contains a credential field (${where(`${path}.${key}`)})`)
      walk(child, `${path}.${key}`, depth + 1)
    }
  }
  walk(value, label, 0)
}
