// Leak, security and lint-debt ratchet. Biome cannot see a listener that is never removed or a timer that is never stopped, so this does.
//
//  HARD rules (never allowed, no baseline):
//    - eval(), new Function(), document.write(), shell: true, a key-shaped secret in a tracked file
//    - Access-Control-Allow-Origin set outside the hub (the hub guards who may call it: src/server/hub/origin-guard.js)
//    - an x-html that is not an icon and not on the audited list below (every x-html must be safe: escaped or sanitized)
//  RATCHETS (the files that have them today are in safety-baseline.json; a file may not get worse, a new file starts clean):
//    - listeners   addEventListener on window/document with fewer removals than adds, in a file that is not a one-time app singleton
//    - timers      setInterval with fewer clearInterval in the file
//    - observers   MutationObserver/ResizeObserver/IntersectionObserver with no disconnect() in the file
//    - lint debt   Biome warnings per rule (cognitive complexity, assignments in expressions, ...): the total per rule may not grow
// `bun run check:safety -- --update` records a lower baseline after a clean-up.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'

const BASELINE = new URL('./safety-baseline.json', import.meta.url)
const files = spawnSync('git', ['ls-files', 'src/**/*.js', 'src/**/*.html', 'extension/**/*.js'], { encoding: 'utf8' })
  .stdout.split('\n')
  // a file deleted in the working tree is still listed by git until the deletion is staged
  .filter(
    (f) =>
      f && existsSync(f) && !/extension\/chrome\/(render|logo)\.js$/.test(f) && !/\/assets\/(vendor|lib)\//.test(f),
  )
const text = Object.fromEntries(files.map((f) => [f, readFileSync(f, 'utf8')]))
const count = (s, re) => (s.match(re) || []).length

// x-html expressions that are not an icon and were audited (their output is escaped or sanitized by the function named)
const XHTML_OK = new Set([
  'vchips(q.text)',
  'showHtml',
  'flowLogHtml(m.flowLog, { compact: true })',
  'bodyHtml(n)',
  'replyHtml(c)',
])
const NO_SECRET =
  /\b(sk-(?:ant-)?[A-Za-z0-9_-]{32,}|AIza[0-9A-Za-z_-]{35}|ghp_[A-Za-z0-9]{36}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/

const hard = []
const now = { listeners: {}, timers: {}, observers: {}, lint: {} }
for (const [f, s] of Object.entries(text)) {
  const code = f.endsWith('.js') ? s : ''
  if (code) {
    if (/(^|[^\w.$])eval\(/.test(code) && !/\bmodel\.eval\(|\.eval\(/.test(code)) hard.push(`${f}: eval()`)
    if (
      /new Function\(/.test(code) &&
      !/script-worker|capability\/script|builtin-tools|extension\/chrome\/background\.js|browser-hub\/routines\.js/.test(
        f,
      )
    )
      hard.push(`${f}: new Function()`)
    if (/document\.write\(/.test(code)) hard.push(`${f}: document.write()`)
    if (/(?:spawn|exec)[^\n]*shell:\s*true/.test(code)) hard.push(`${f}: shell: true`)
    if (/access-control-allow-origin/i.test(code) && !/server\/hub\/(local-hub|origin-guard)\.js$/.test(f))
      hard.push(`${f}: sets Access-Control-Allow-Origin (only the hub may, behind origin-guard)`)
    const add = count(code, /\b(?:window|document)\.addEventListener\(/g)
    const rem = count(code, /\bremoveEventListener\(|\{\s*once:\s*true\s*\}|\bsignal\b/g)
    if (add > rem) now.listeners[f] = add - rem
    const si = count(code, /\bsetInterval\(/g),
      ci = count(code, /\bclearInterval\(/g)
    if (si > ci) now.timers[f] = si - ci
    const ob = count(code, /new (?:Mutation|Resize|Intersection)Observer\(/g)
    if (ob > 0 && !/\.disconnect\(/.test(code)) now.observers[f] = ob
  }
  if (NO_SECRET.test(s) && !/test|fixture/.test(f)) hard.push(`${f}: looks like a key or a private key`)
  if (f.endsWith('.html')) {
    for (const m of s.matchAll(/x-html="([^"]*)"/g)) {
      const e = m[1].trim()
      if (!/^zodIcon\(/.test(e) && !XHTML_OK.has(e))
        hard.push(
          `${f}: x-html="${e}" is not on the audited list (escape it or sanitize it, then add it to check-safety.mjs)`,
        )
    }
  }
}

// Biome's warnings by rule (the debt that is left): the totals may not grow
try {
  const out = JSON.parse(
    spawnSync('bunx', ['biome', 'lint', '--reporter=json', '--max-diagnostics=5000', '--diagnostic-level=warn'], {
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      shell: process.platform === 'win32', // bunx is a .cmd shim on Windows
    }).stdout,
  )
  for (const d of out.diagnostics || []) now.lint[d.category] = (now.lint[d.category] || 0) + 1
} catch (e) {
  hard.push(`could not read Biome's warnings: ${e.message}`)
}

if (process.argv.includes('--update')) {
  writeFileSync(BASELINE, `${JSON.stringify(now, null, 2)}\n`)
  console.log('safety baseline updated')
  process.exit(0)
}

let base = { listeners: {}, timers: {}, observers: {}, lint: {} }
try {
  base = JSON.parse(readFileSync(BASELINE, 'utf8'))
} catch {}
const worse = []
for (const kind of ['listeners', 'timers', 'observers'])
  for (const [f, n] of Object.entries(now[kind]))
    if (n > (base[kind]?.[f] ?? 0))
      worse.push(
        `${f}: ${kind} not cleaned up (${n}${base[kind]?.[f] ? `, was ${base[kind][f]}` : ''}) — remove what you add: removeEventListener / clearInterval / disconnect, or tie it to an AbortController signal`,
      )
for (const [rule, n] of Object.entries(now.lint))
  if (n > (base.lint?.[rule] ?? 0))
    worse.push(`${rule}: ${n} warnings (was ${base.lint?.[rule] ?? 0}) — fix the new ones`)

for (const m of [...hard, ...worse]) console.error(m)
if (hard.length || worse.length) process.exit(1)
const debt = (k) => Object.keys(now[k]).length
console.log(
  `safety ok (leak debt: ${debt('listeners')} files with unpaired listeners, ${debt('timers')} with unpaired timers, ${debt('observers')} with observers; ${Object.values(now.lint).reduce((a, b) => a + b, 0)} lint warnings; none growing)`,
)
