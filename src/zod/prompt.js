// The part of the agent's instructions that says what can be called, generated from the object itself, so the prompt cannot
// drift from what the object really holds. It names families and a few actions and points at capability_inspect for the rest:
// the contract and the code behind a call are read from the object when needed, not recited here.
import { registry } from '../server/capability/bridge.js'
import { createZod } from './index.js'
import { capabilitiesFromRegistry } from './registry.js'

const MAX_FAMILIES = 30
const SAMPLE = 4
// what a program cannot call (the tools around it), so the prompt does not offer it
const NOT_FOR_PROGRAMS = new Set(['capability', 'routine', 'undeclared'])

const leaves = (node) =>
  typeof node === 'function' ? 1 : Object.values(node).reduce((n, child) => n + leaves(child), 0)

/** @param {any} [reg] a capability registry (default: the app's) */
export function zodPreamble(reg = registry, { depth = 1, maxChars = 2500 } = {}) {
  const zod = createZod({ capabilities: capabilitiesFromRegistry(reg) })
  const families = zod
    .help()
    .capabilities.filter((f) => !NOT_FOR_PROGRAMS.has(f))
    .sort()
  if (!families.length) return ''
  const line = (f) => {
    const actions = Object.keys(zod.capabilities[f])
    const more = actions.length > SAMPLE ? ', …' : ''
    return `- zod.${f}: ${leaves(zod.capabilities[f])} calls, like ${actions.slice(0, SAMPLE).join(', ')}${more}`
  }
  // depth 1: the families. depth 2: also each family's calls by name. Either way the block never passes maxChars, so it does not
  // grow with the object: what is cut is counted and capability_inspect / zod.outline reach the rest.
  const deeper = (f) => (depth >= 2 ? `\n    ${Object.keys(zod.capabilities[f]).slice(0, 12).join(', ')}` : '')
  const out = [
    'The zod object holds everything a program can call: zod.<family>.<action>(args), run with routine_run. Read what a call takes and does with capability_inspect { path: "capabilities.<family>.<action>", source: true } before guessing.',
    ...families.slice(0, MAX_FAMILIES).map((f) => line(f) + deeper(f)),
    ...(families.length > MAX_FAMILIES
      ? [`- …and ${families.length - MAX_FAMILIES} more families (capability_inspect shows them)`]
      : []),
  ]
  const kept = []
  let used = 0
  for (const l of out) {
    if (used + l.length > maxChars) break
    kept.push(l)
    used += l.length + 1
  }
  if (kept.length < out.length) kept.push(`- …${out.length - kept.length} more lines cut (zod.outline shows them)`)
  return kept.join('\n')
}
