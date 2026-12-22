// ── What every other tool may do, declared in one place ───────────────────────────────────────────────────────────────────────────
// The terminal and MCP tools declare themselves (families.js, mcp.js) with their own card sentences. The files tools and routine_run
// are declared here: a risk, an id, a place in the registry and an effect for every call.
// A tool with no entry here is a mistake the contract test catches; until someone declares it, its risk is read off its replay flag.
import { hintsOf } from '../../shared/capability/kernel.js'
import { GOVERNED, govern, registry } from './bridge.js'
import { startEffectStore } from './effects.js'
import { planScript } from './script.js'

const R = 'read'
const W = 'write'
const X = 'exec'

/** tool name -> its risk. The id is the name with its first _ as a dot (`app.<name>` for a one-word name), unless a family says otherwise. */
export const DECLARED_ALL = {
  // the browser: reading a page is free, acting in the person's own browser is external, a script is exec
  ...Object.fromEntries(
    ['status', 'profiles', 'tabs', 'snapshot', 'find', 'wait_for', 'screenshot', 'wait'].map((n) => [
      `browser_${n}`,
      R,
    ]),
  ),
  ...Object.fromEntries(
    [
      'open',
      'navigate',
      'hover',
      'fill',
      'activate',
      'click',
      'type',
      'select',
      'press',
      'scroll',
      'close_tab',
      'tab_actions',
      'windows',
      'tab_groups',
      'bookmarks',
      'history',
      'downloads',
      'recently_closed',
    ].map((n) => [`browser_${n}`, 'external']),
  ),
  browser_eval: X,
  // the whole desktop: looking is free of cost but external, pressing a key or a button on the person's own computer is external, changing the system is exec
  computer_status: R,
  ...Object.fromEntries(
    ['screenshot', 'click', 'move', 'type', 'key', 'scroll'].map((n) => [`computer_${n}`, 'external']),
  ),
  computer_setup: X,
  routine_run: X,
  routine_save: W,
  // Zod changing itself: looking at a setting is free, changing one is a write, a routine's on, off and run are exec
  zod_setting: R,
  zod_set: W,
  zod_ui: R,
  zod_routine: X,
  // Zod looking after itself: checking is free, tidying and noting are writes
  zod_show: R,
  connector_list: R,
  connector_add_server: X,
  connector_enable: W,
  connector_remove: 'destroy',
  zod_health: R,
  zod_tidy: W,
  icm_read: R,
  icm_note: W,
  // public web pages, read as text (what comes back is data from outside: UNTRUSTED below)
  web_search: R,
  web_fetch: R,
  web_fetch_many: R,
  // the data folder, read and written as plain files
  files_list: R,
  files_read: R,
  files_write: W,
}

// Dry-run plans for changes that can describe themselves.
const PLANS = {
  routine_run: async (a) => {
    const r = await planScript({ code: String(a?.code || '') })
    return r.ok ? { would: r.effects.map((e) => `${e.id} ${JSON.stringify(e.args)}`) } : { error: r.error }
  },
}

// what comes in from outside: a page, a search, a browser tab. A script that read any of it says so, so its text is treated as data.
const UNTRUSTED = /^(web_|browser_)/

const idOf = (name) => (name.includes('_') ? name.replace('_', '.') : `app.${name}`)

/** The declaration for a tool: its entry, or (a mistake the contract test names) a guess from its replay flag. */
export function declarationOf(tool) {
  const risk = DECLARED_ALL[tool.name]
  return risk ? { risk, declared: true } : { risk: tool.replay === 'safe' ? R : W, declared: false }
}

/**
 * Every tool in the list, governed: the same tool and the same approval chain, now declared, in the registry and recorded. A tool that
 * is already governed (the screen, workspace, terminal and MCP tools declare themselves) is left as it is.
 */
export function governTools(tools, reg = registry) {
  if (reg === registry) startEffectStore()
  return tools.map((tool) => {
    // capability_do is a router: its target's declaration is the authority and records the effect.
    if (tool[GOVERNED] || tool.name === 'capability_do' || typeof tool.execute !== 'function') return tool
    const d = declarationOf(tool)
    return govern(
      tool,
      {
        risk: d.risk,
        id: idOf(tool.name),
        legacy: true,
        ...(UNTRUSTED.test(tool.name) ? { untrusted: true } : {}),
        ...(PLANS[tool.name] ? { plan: PLANS[tool.name] } : {}),
      },
      reg,
    )
  })
}

/** The MCP hints for a tool, from what it is declared to do: what /mcp tells a client so it can decide how careful to be. */
export const annotationsFor = (tool) => hintsOf({ risk: declarationOf(tool).risk })
