// ── What is in front of the model, and what the chat says about it ───────────────────────────────────────────────────────────────────────
// Four tools for the model (files_list, files_read, routine_run, routine_save); writing files, the terminal, the browser and the web are capabilities a script reaches. Everything else Zod can do is a
// script (scripts/) that calls a capability, so there is no second list of tools here: no labels, summaries or approval sentences per
// feature. Approvals stay in code: files_write and any terminal command that changes things ask; routine_run asks for the changes its
// plan would make (capability/script-tool.js).
import { clip } from '../../shared/text/clip.js'
import { familyApproval, governedTerminal, isFamily } from '../capability/families.js'
import { withPreflight } from '../capability/script-check.js'
import { scriptSaveTool, withKeepOffer } from '../capability/script-save.js'
import { scriptApproval, scriptTools } from '../capability/script-tool.js'
import { connectorTools } from '../connectors/manage-tools.js'
import { connectedTools as mcpConnectedTools } from '../connectors/mcp-client.js'
import { BROWSER_LABEL, browserActivity, browserApproval, browserPreamble } from './browser.js'
import { governedBrowser } from './browser-capabilities.js'
import {
  COMPUTER_LABEL,
  computerActivity,
  computerApproval,
  computerPreamble,
  governedComputer,
} from './computer-tools.js'
import { filesTools } from './files-tools.js'
import { maintenanceTools } from './maintenance-tools.js'
import { showTools } from './show-tool.js'
import { TERMINAL_LABEL, terminalActivity, terminalPreamble } from './terminal.js'
import { webTools } from './web.js'
import { zodTools } from './zod-tools.js'

/** The tools of the model, ungoverned (the harness governs and offers them). */
// the browser tools are offered only while the Browser control switch is on (the harness defers them otherwise); the extension itself is the computer's
export const coreTools = () => [
  ...filesTools(),
  ...zodTools(),
  ...maintenanceTools(),
  ...showTools(),
  ...connectorTools(),
  ...scriptTools()
    .map(withKeepOffer)
    .map((t) => withPreflight(t)),
  scriptSaveTool(),
  ...webTools(),
  ...governedTerminal(),
  ...governedBrowser(),
  ...governedComputer(),
]

export const TOOL_LABEL = {
  files_list: 'Look at files',
  files_read: 'Read a file',
  files_write: 'Write a file',
  routine_run: 'Plan',
  routine_save: 'Save a routine',
  zod_setting: 'Look at a setting',
  zod_set: 'Change a setting',
  zod_ui: 'Show a component',
  zod_routine: 'Routines',
  zod_show: 'Show a screen',
  connector_list: 'Look at the connectors',
  connector_add_server: 'Connect an app',
  connector_enable: 'Switch a connector',
  connector_remove: 'Remove a connector',
  zod_health: 'Check Zod',
  zod_tidy: 'Tidy Zod',
  icm_read: 'Read the ICM',
  icm_note: 'Note in the ICM',
  web_search: 'Search the web',
  web_fetch: 'Read a web page',
  web_fetch_many: 'Read web pages',
  ...BROWSER_LABEL,
  ...COMPUTER_LABEL,
  ...TERMINAL_LABEL,
}

/** The sentence an Allow / Deny card shows for a call of ours, or '' when nothing in it needs a person. */
export function approvalFor(name, args = {}) {
  if (name === 'routine_save')
    return `Save this script as the routine ${String(args.id || '')} (${String(args.when || 'by hand')} — ${String(args.what || '')})`
  if (name === 'connector_add_server')
    return `Connect ${String(args.name || 'an app')}: ${
      args.url
        ? `an address, ${String(args.url).slice(0, 80)}`
        : `a program run on this computer, ${String(`${args.command || ''} ${args.args || ''}`)
            .trim()
            .slice(0, 100)}`
    }`
  if (name === 'connector_enable')
    return `${args.enabled === false ? 'Switch off' : 'Switch on'} the connector ${String(args.id || '')}`
  if (name === 'connector_remove') return `Remove the connector ${String(args.id || '')} for good`
  if (name === 'zod_tidy' && args.apply)
    return `Tidy Zod: remove ${String(args.what || 'all')} older than ${Number(args.olderThanDays) || 30} days`
  if (name === 'icm_note') return `Note in the ICM (${String(args.kind || 'experience')}): ${clip(args.text || '', 80)}`
  if (name === 'zod_set') return `Change the setting ${String(args.setting || '')} to ${String(args.value ?? '')}`
  if (name === 'zod_routine' && args.action !== 'list')
    return `${args.action === 'run' ? 'Run' : args.action === 'on' ? 'Turn on' : 'Turn off'} the routine ${String(args.name || '')}`
  return name === 'files_write' ? `Write the file ${String(args.path || '')}` : ''
}

/** Does this call need a person's OK? -> the sentence for the card, or ''. */
export async function extraApprovalFor(name, args = {}) {
  if (isFamily(name)) return familyApproval(name, args)
  if (name === 'routine_run') return scriptApproval(args, extraApprovalFor)
  if (name.startsWith('browser_')) return browserApproval(name, args)
  if (name.startsWith('computer_')) return computerApproval(name, args)
  return ''
}

/** The line the chat shows while a tool runs. */
export function activity(name, args = {}, label = '') {
  if (name.startsWith('terminal_')) return terminalActivity(name, args)
  if (name.startsWith('browser_')) return browserActivity(name, args)
  if (name.startsWith('computer_')) return computerActivity(name)
  if (name === 'files_list' || name === 'files_read') return `${label || 'Reading'} ${clip(args.path || '', 80)}`.trim()
  if (name === 'files_write') return `Writing ${clip(args.path || '', 80)}`
  if (name === 'routine_run') return 'Planning'
  if (name === 'routine_save') return `Saving the routine ${clip(args.id || '', 40)}`
  if (name === 'zod_set') return `Setting ${clip(args.setting || '', 40)} to ${clip(args.value ?? '', 40)}`
  if (name.startsWith('connector_'))
    return name === 'connector_list'
      ? 'Looking at the connectors'
      : `Connectors: ${name.slice(10).replace('_', ' ')} ${clip(args.name || args.id || '', 40)}`.trim()
  if (name === 'zod_show') return `Showing ${clip(args.screen || '', 40)}`
  if (name === 'zod_health') return 'Checking how Zod is doing'
  if (name === 'zod_tidy') return args.apply ? 'Tidying Zod' : 'Looking at what could be tidied'
  if (name === 'icm_read') return `Reading the ICM${args.kind ? `: ${args.kind}` : ''}`
  if (name === 'icm_note') return 'Noting in the ICM'
  if (name === 'zod_ui') return `Building: ${clip(args.request || '', 60)}`
  if (name === 'zod_setting') return args.setting ? `Looking at ${clip(args.setting, 40)}` : 'Looking at the settings'
  if (name === 'zod_routine') return `Routines: ${clip(`${args.action || ''} ${args.name || ''}`, 50)}`
  if (name === 'web_search') return `Searching for ${clip(args.query || '', 60)}`
  if (name === 'web_fetch') return `Reading ${clip(args.url || '', 80)}`
  if (name === 'web_fetch_many') return `Reading ${(args.urls || []).length} pages`
  return label
}

/** One line for a finished call. */
export function summarize(_name, out, isError) {
  let error = ''
  try {
    error = JSON.parse(out)?.error || ''
  } catch {
    /* plain text */
  }
  if (isError || error) return `Failed: ${String(error || out).slice(0, 200)}`
  return String(out).slice(0, 160)
}

/** What the agent is told about MCP and the terminal (a section of its instructions, rebuilt each turn). */
export function reachPreamble() {
  const lines = []
  try {
    const by = new Map()
    for (const t of mcpConnectedTools()) {
      if (!by.has(t.serverName)) by.set(t.serverName, [])
      by.get(t.serverName).push(String(t.tool?.name || ''))
    }
    if (by.size)
      lines.push(
        'Connected MCP servers (call a tool from a routine: routine_run, zod.mcp.<server>.<tool>(args); never answer from memory what one of these can tell you): ' +
          [...by]
            .slice(0, 12)
            .map(([n, ts]) => `${n} (${ts.filter(Boolean).slice(0, 14).join(', ')}${ts.length > 14 ? ', …' : ''})`)
            .join('; ') +
          '.',
      )
  } catch {
    /* no MCP servers in this process */
  }
  const bb = browserPreamble()
  if (bb) lines.push(bb)
  const cc = computerPreamble()
  if (cc) lines.push(cc)
  const tt = terminalPreamble()
  if (tt) lines.push(tt)
  lines.push('Put any code in a fenced block with its language, never as plain paragraphs.')
  return lines.join('\n')
}
