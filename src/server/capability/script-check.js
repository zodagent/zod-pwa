// ── Look before running: every zod.<family>.<action> a plan names must exist ───────────────────────────────────────────────────────
// A plan that calls something that is not there used to fail in the middle of the run (after the other steps had already been done), one missing
// name at a time, each costing a model round trip. This reads the program first, finds every call that does not exist, and answers once with all of
// them, what is there instead (the family's real calls, with what each does) and the nearest names: so the next version of the plan is right.
import { registry } from './bridge.js'

// what the zod object itself has besides the capability families (shared/ZOD: zod.help(), zod.inspect(), ...)
const OWN = new Set([
  'help',
  'inspect',
  'outline',
  'source',
  'environment',
  'state',
  'extend',
  'execute',
  'capabilities',
  'code',
  'mcp',
  'load',
  'save',
  'routines',
])
const CALL = /\bzod\.([a-z][a-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)/g

const distance = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length][b.length]
}
const nearest = (word, names, n = 3) => [...names].sort((x, y) => distance(word, x) - distance(word, y)).slice(0, n)

/** The calls in `code` that do not exist: [{ ref, family?: [{ id, what }], nearest }]. [] when all are there (or the registry has nothing to compare with). */
export function missingCalls(code, reg = registry) {
  const caps = reg.list()
  if (!caps.length) return []
  const families = new Map()
  for (const c of caps) {
    const [f, ...rest] = String(c.id).split('.')
    if (!families.has(f)) families.set(f, [])
    families.get(f).push({
      id: rest.join('.'),
      what: String(c.summary || '')
        .split(/[.\n]/)[0]
        .slice(0, 90),
    })
  }
  const seen = new Set()
  const out = []
  for (const m of String(code).matchAll(CALL)) {
    const [, fam, act] = m
    const ref = `zod.${fam}.${act}`
    if (fam === 'mcp' || seen.has(ref)) continue // zod.mcp.<server>.<tool> is named by the connected servers, not listed here
    seen.add(ref)
    if (families.has(fam)) {
      if (!reg.get(`${fam}.${act}`) && !(fam === 'routines' && act === 'call'))
        out.push({
          ref,
          family: families.get(fam),
          nearest: nearest(
            act,
            families.get(fam).map((x) => x.id),
          ),
        })
    } else if (!OWN.has(fam)) out.push({ ref, nearest: nearest(fam, [...families.keys()]).map((f) => `zod.${f}`) })
  }
  return out
}

/** One answer for all of them, in words the next version of the plan can use. */
export function missingText(missing) {
  return missing
    .map((m) =>
      m.family
        ? `${m.ref} does not exist. zod.${m.ref.split('.')[1]} has: ${m.family.map((x) => `${x.id}${x.what ? ` (${x.what})` : ''}`).join('; ')}.`
        : `${m.ref} does not exist (nearest: ${m.nearest.join(', ') || 'none'}). zod.help() lists every call by group; zod.help('some words') finds one.`,
    )
    .join(' ')
}

/** routine_run, refusing a plan that names calls that do not exist: nothing runs, and the answer says what is there instead. */
export function withPreflight(tool, reg = registry) {
  if (tool.name !== 'routine_run') return tool
  return {
    ...tool,
    async execute(args, ...rest) {
      // a chat that has not yet run a routine has no zod.app in the registry (it is added by refreshCapabilities): complete it first, or every
      // zod.app.* call is refused as "does not exist"
      if (reg === registry && /\bzod\.\w/.test(String(args?.code || '')))
        await (await import('../schedules/capabilities.js')).ensureCapabilities()
      const missing = missingCalls(args?.code, reg)
      if (missing.length)
        return {
          output: [{ type: 'text', text: JSON.stringify({ ok: false, error: missingText(missing), changes: [] }) }],
          isError: true,
        }
      return tool.execute(args, ...rest)
    },
  }
}
