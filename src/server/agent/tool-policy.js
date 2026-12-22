// ── What each app tool may do: off | ask | allow ───────────────────────────────────────────────────────────────────────────
// The Connectors page shows every tool of an app (Schedules, Connectors…) and lets the person set it. A tool with no entry keeps its
// own rule (a read-only one runs, one that changes things asks). MCP servers keep theirs in their own config (mcp-client.js).
//   off    the agent may not use it: the call is refused with a plain reason
//   ask    every call shows Allow / Deny, even one the tool would run on its own
//   allow  runs without asking
import { statePath } from '../core/data-root.js'
import { readJson, withLock, writeJson } from '../core/files.js'
import { once } from '../core/once.js'
import { activeOff } from '../core/routine-folders.js'

const POLICY = () => statePath('tools', 'policy.json')

export { personOnly } from '../../shared/person-only.js'
export const readPolicy = () => {
  const v = readJson(POLICY(), {})
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
}
// the routines that are on can only narrow: a tool one lists is off whatever the person set (routine-folders.js)
export const policyOf = (name) => (activeOff().has(name) ? 'off' : readPolicy()[name] || '')
export function setPolicy(map) {
  return withLock(
    'tool-policy',
    () => {
      const next = readPolicy()
      for (const [k, v] of Object.entries(map || {})) {
        if (['off', 'ask', 'allow'].includes(v)) next[k] = v
        else delete next[k]
      }
      writeJson(POLICY(), next)
      return next
    },
    'changing what a tool may do',
  )
}

// the tools each app really has, as the agent sees them. The agent runs in its own thread and the Connectors page in another, so the list
// goes through the shared store: the harness writes it each time it takes an app's tools in, the page reads it.
const KNOWN = () => statePath('tools', 'known.json')
const readKnown = () => {
  const v = readJson(KNOWN(), {})
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
}
export function registerAppTools(id, tools) {
  const list = (tools || []).map((t) => ({
    name: t.name,
    description: String(t.description || '')
      .split('\n')[0]
      .slice(0, 220),
    readOnly: t.replay === 'safe',
  }))
  if (JSON.stringify(readKnown()[id]) === JSON.stringify(list)) return
  withLock(
    'tool-known',
    () => {
      const all = readKnown()
      all[id] = list
      writeJson(KNOWN(), all)
    },
    'listing the tools an app has',
  )
}
const probed = once(() => ({ done: false })) // the built-in apps' tools are listed into the state once
// the apps that come with Zod are asked once, in a process of their own, so their tools are known before they ever run. This must not block:
// it used to wait for the process with spawnSync (up to 20 s), which froze the whole server (every request, a window's saves included) the
// first time a chat or the Connectors page asked for the tools.
function probeBuiltins() {
  if (probed().done) return
  probed().done = true
  try {
    const script = new URL('./builtin-tools-probe.mjs', import.meta.url).pathname
    const proc = Bun.spawn([process.execPath, script], { stdout: 'pipe', stderr: 'ignore' })
    const timer = setTimeout(() => {
      try {
        proc.kill()
      } catch {
        /* ended */
      }
    }, 20000)
    new Response(proc.stdout)
      .text()
      .then((out) => {
        clearTimeout(timer)
        const line = String(out || '')
          .split('\n')
          .find((l) => l.startsWith('@@tools '))
        if (line) {
          const got = JSON.parse(line.slice(8))
          for (const [id, list] of Object.entries(got)) if (!readKnown()[id]) registerAppTools(id, list)
        }
      })
      .catch(() => {
        clearTimeout(timer)
      })
  } catch {
    /* they are listed once they run */
  }
}
export const appToolsOf = (id) => {
  const k = readKnown()
  if (!k[id]) {
    probeBuiltins()
    return readKnown()[id] || []
  }
  return k[id]
}
