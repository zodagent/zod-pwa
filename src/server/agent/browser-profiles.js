// ── Several Chrome profiles at once: one agent works in all of them, in the same moment ──────────────────────────────────────────────────
// Every Chrome profile with the Zod extension opens its own connection, and each says who it is in its hello (a label the person gave it, such as
// "Work" or "Personal", and an instance id the extension made for itself). The agent addresses one with `browser` ("Work", the first letters of its id, or
// its number in browser_profiles); with several connected there is no guessing which one a click was meant for, so a command with no `browser` and no
// tab the app has seen says so and lists them. A tab id belongs to the profile that gave it, so a command that names a tab goes to its owner. `browser_tabs`
// with no `browser` asks every profile at once and says whose each tab is. Commands to different profiles run side by side: read a page in one profile
// while another profile is being filled in.
import { defineTool, Type } from '../../engine/define.js'

const owners = new Map() // tab id -> the connection that has it (unique across profiles: they share one Chrome)
const live = (clients) => [...clients].filter((c) => c.hello)
/** What a profile is called: the label the person gave it, else "Chrome" and the start of its id. */
export const labelOf = (h) =>
  String(h?.label || '').trim() || `Chrome ${String(h?.instance || h?.id || '').slice(0, 4)}`.trim()
const list = (cs) => cs.map((c, i) => `${i + 1}. ${labelOf(c.hello)}`).join(', ')

/** Which profile(s) a command goes to: { c } one, { all } every one, or { error } with what to say. */
export function pick(clients, cmd, args = {}) {
  const cs = live(clients)
  if (!cs.length) return { none: true }
  const ref = String(args.browser ?? '')
    .trim()
    .toLowerCase()
  if (ref) {
    const n = Number(ref)
    const c =
      (Number.isInteger(n) && n >= 1 && cs[n - 1]) ||
      cs.find((x) => labelOf(x.hello).toLowerCase() === ref) ||
      cs.find((x) =>
        String(x.hello.instance || '')
          .toLowerCase()
          .startsWith(ref),
      ) ||
      cs.find((x) => labelOf(x.hello).toLowerCase().includes(ref))
    return c ? { c } : { error: `no connected Chrome profile matches "${args.browser}"; connected: ${list(cs)}` }
  }
  if (cs.length === 1) return { c: cs[0] }
  const owner = args.tabId != null ? owners.get(Number(args.tabId)) : null
  if (owner && cs.includes(owner)) return { c: owner }
  if (cmd === 'tabs') return { all: cs }
  return {
    error: `${cs.length} Chrome profiles are connected (${list(cs)}): say which one with browser, for example browser: "${labelOf(cs[0].hello)}" (browser_profiles lists them)`,
  }
}

/** Remember which profile a tab belongs to, from what it answered. */
function learn(c, r) {
  const tabs = Array.isArray(r) ? r : [r]
  for (const t of tabs) {
    const id = t?.id ?? t?.tabId
    if (Number.isFinite(id)) owners.set(Number(id), c)
  }
}

/** What goes to the extension: the command with the profile named out of it. */
const clean = ({ browser: _b, ...rest } = {}) => rest

/** `browser_tabs` over every profile: one list, each tab marked with its profile. */
function mergeTabs(parts) {
  const out = []
  for (const { c, x } of parts) {
    learn(c, x)
    for (const t of Array.isArray(x) ? x : []) out.push({ ...t, browser: labelOf(c.hello) })
  }
  return out
}

/** The profiles, for the agent: name, number, version, and how many tabs the app has seen there. */
const describe = (clients) =>
  live(clients).map((c, i) => ({
    number: i + 1,
    browser: labelOf(c.hello),
    version: c.hello.version,
    id: c.hello.instance || c.hello.id || '',
    tabsSeen: [...owners.values()].filter((o) => o === c).length,
  }))

/** Every browser tool takes the same optional `browser`; the profiles tool names what can go in it. */
export function withProfile(tools) {
  const one = Type.Optional(
    Type.String({
      description:
        'which Chrome profile, when several are connected: its label ("Work"), the start of its id, or its number in browser_profiles. Not needed with one profile, or with a tabId from browser_tabs',
    }),
  )
  for (const t of tools)
    if (t.parameters?.properties && !t.parameters.properties.browser) t.parameters.properties.browser = one
  return tools
}

/** The one function browser.js sends every command through: to a profile, or to all of them for the tab list; the promises are independent, so commands to different profiles overlap. */
export function makeRelay({ clients, waiting, next, agentField, notPaired }) {
  const sendTo = (c, cmd, args, timeoutMs) =>
    new Promise((resolve, reject) => {
      const id = next()
      const timer = setTimeout(() => {
        waiting.delete(id)
        reject(new Error(`the browser did not answer in time (${cmd})`))
      }, timeoutMs)
      waiting.set(id, { resolve, reject, timer })
      try {
        c.ws.send(JSON.stringify({ id, cmd, args, ...agentField() }))
      } catch (e) {
        clearTimeout(timer)
        waiting.delete(id)
        reject(e)
      }
    })
  return async (cmd, args = {}, timeoutMs = 30000) => {
    const r = pick(clients, cmd, args)
    if (r.none) throw new Error(notPaired)
    if (r.error) throw new Error(r.error)
    const rest = clean(args)
    if (r.all)
      return mergeTabs(await Promise.all(r.all.map((c) => sendTo(c, cmd, rest, timeoutMs).then((x) => ({ c, x })))))
    const x = await sendTo(r.c, cmd, rest, timeoutMs)
    learn(r.c, x)
    return x
  }
}

/** browser_profiles: what is connected, and how to name it. */
export const profilesTool = (clients, text) =>
  defineTool({
    name: 'browser_profiles',
    replay: 'safe',
    description:
      'The Chrome profiles connected, by name and number. With more than one, give browser (its name, or its number) to a command; browser_tabs lists the tabs of all of them at once, so you can read a page in one profile and act in another at the same time.',
    parameters: Type.Object({}),
    async execute() {
      return text({
        profiles: describe(clients),
        hint: 'Name one in `browser`; a tabId from browser_tabs already says which profile it is in.',
      })
    },
  })
