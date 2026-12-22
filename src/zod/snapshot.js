// The zod object as one plain, readable snapshot for the side panel: what the AI is told (instructions), what it can call
// (capabilities, by family, with the person's off/ask/allow beside each), and the parts around it. Read-only; the one write the panel
// makes is the person's off/ask/allow for a capability (setPolicy), which is the same setting the kernel already obeys.
import { policyOf, setPolicy } from '../server/agent/tool-policy.js'
import { createZod } from './index.js'
import { capabilitiesFromRegistry } from './registry.js'

const nameOf = (id) => id.replace(/\./g, '_')
/** The key the person's setting is stored under for a capability (the same one the kernel reads). */
const policyKey = (cap) => cap.tool || nameOf(cap.id)

/**
 * @param {{ list: () => any[] }} reg a capability registry
 * @param {{ routines?: number, promptOn?: boolean }} [extra]
 */
export function zodSnapshot(reg, { routines = 0, promptOn = false } = {}) {
  const zod = createZod({})
  const families = new Map()
  for (const cap of reg.list()) {
    const [family] = cap.id.split('.')
    if (!families.has(family)) families.set(family, [])
    families.get(family).push({
      id: cap.id,
      key: policyKey(cap),
      summary: String(cap.summary || '').slice(0, 200),
      risk: cap.risk,
      policy: policyOf(policyKey(cap)) || '',
    })
  }
  const list = [...families.entries()]
    .map(([id, actions]) => ({ id, actions: actions.sort((a, b) => a.id.localeCompare(b.id)) }))
    .sort((a, b) => a.id.localeCompare(b.id))
  return {
    instructions: zod.instructions,
    promptOn,
    core: zod.help().core,
    families: list,
    calls: list.reduce((n, f) => n + f.actions.length, 0),
    routines,
  }
}

/** Set (or clear, with '') the person's off/ask/allow for the capabilities with these keys. Only keys the registry holds. */
export function setCapabilityPolicy(reg, keys, policy) {
  const known = new Set(reg.list().map(policyKey))
  const map = {}
  for (const k of keys) if (known.has(k)) map[k] = policy
  if (!Object.keys(map).length) return false
  setPolicy(map)
  return true
}

/** What one call of the object is and the code behind it, for the explorer. Only capabilities.* paths. */
export function zodInspect(reg, path) {
  if (!/^capabilities\.[a-z0-9_]+(\.[a-z0-9_]+)*$/i.test(String(path || ''))) return null
  const zod = createZod({ capabilities: capabilitiesFromRegistry(reg) })
  const info = zod.inspect(path)
  if (info.type === 'undefined') return null
  return { info, source: zod.source(path) ?? '' }
}
