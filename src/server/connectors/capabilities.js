// ── What this Zod can do RIGHT NOW ─────────────────────────────────────────────────────────────
// The person can switch any connector off, or disconnect an MCP server, and the answer to "what can you
// do" has to move with it. Everything here is read from the one list the Connectors page shows (connector-registry.js)
// — never from a fixed description of what Zod *could* do. A prompt that recites the whole
// feature list is what made the agent promise schedules and app pages the person had turned off that morning.

import { zodPreamble } from '../../zod/prompt.js'
import { once } from '../core/once.js'
import { onToolsChange } from '../hub/host.js'
import { everything } from './connector-registry.js'

// 'on' means it is running and its tools are really there; 'error' means it is switched on but did not start (it is
// offered as a thing to fix, not as an ability); 'off' is everything else.
const stateOf = (c) => (c.status === 'connected' ? 'on' : c.enabled ? 'error' : 'off')

// Every run asks for this (the prompt, the offline answer), and building it reads each app's manifest,
// so a result is kept for a moment. It is dropped the instant anything the person can change here changes (an app starting or
// stopping, a Connectors action), so the short lifetime only covers what changes by itself (an MCP server dropping).
const KEEP_MS = 2000
const kept = once(() => ({ at: 0, value: null }))
export const dropCapabilities = () => {
  kept().value = null
}
onToolsChange(dropCapabilities)

export function capabilities() {
  const k = kept()
  if (k.value && Date.now() - k.at < KEEP_MS) return k.value
  const value = readCapabilities()
  Object.assign(k, { at: Date.now(), value })
  return value
}

function readCapabilities() {
  // The Connectors page is how the person manages the rest; it is not one of the abilities.
  const rows = everything().filter((c) => !c.locked)
  const by = Object.groupBy(rows, stateOf)
  const brief = (c) => ({ id: c.id, name: c.name, kind: c.kind })
  return {
    on: (by.on || []).map((c) => ({
      ...brief(c),
      description: String(c.description || ''),
      tools: (c.tools || []).map((t) => t.name),
    })),
    off: (by.off || []).map(brief),
    failing: (by.error || []).map((c) => ({ ...brief(c), error: String(c.error || '') })),
  }
}

// is this connector (by id) running right now? The wording of the agent's rules follows the answer.
// a connector that is on, or a part of Zod that is loaded (Flows, Schedules: the Connectors page does not list those, so asking only it
// said they were never running, and every rule about them was left out of the agent's instructions)
export const isRunning = (id) => capabilities().on.some((c) => c.id === id) || id === 'connectors' || id === 'schedules'

const listTools = (c) =>
  c.tools.length ? ` — its tools: ${c.tools.slice(0, 8).join(', ')}${c.tools.length > 8 ? ', …' : ''}` : ''

// The block that goes into the agent's instructions. It is rebuilt for every run, so a connector switched off between
// chats is gone from the next answer, not just from the Connectors page.
export function capabilityPreamble() {
  const { on, off, failing } = capabilities()
  const lines = [
    'What you can do right now starts with this list; use what a job needs without being told. If it needs something not on it, look in scripts/ or add a connector yourself (connector_add_server); else say which switch turns it on (Connectors).',
  ]
  lines.push(
    "- Zod itself: its chats, search over the whole app, the app's own pages and settings, the files attached to and made in this app, the web (search and read), routines called by name, and a sub-agent in its own chat when the person asks for one.",
  )
  if (on.length) lines.push(`- Connectors running: ${on.map((c) => `${c.name} (${c.kind})${listTools(c)}`).join('; ')}`)
  else lines.push('- No connector is running: Zod is on its own, with only what is listed above.')
  if (off.length) lines.push(`- Switched off, not available: ${off.map((c) => c.name).join(', ')}`)
  if (failing.length)
    lines.push(
      '- Switched on but not running (say so; the Connectors page shows the error): ' +
        failing.map((c) => c.name + (c.error ? `: ${c.error}` : '')).join('; '),
    )
  // ZOD_OBJECT_PROMPT=1: what a program can call, generated from the zod object (default off until a real model has compared it)
  if (process.env.ZOD_OBJECT_PROMPT === '1') lines.push(zodPreamble())
  return lines.join('\n')
}
