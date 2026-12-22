// ── What only the person may decide ──────────────────────────────────────────────────────────────────────────────────────────
// Some changes shape what the agent IS or may do, not what it does for someone: its soul (who it is, what it values, what it will not do),
// and the settings that give it new powers, widen what runs without asking, or send what it works on somewhere else. The agent may read them,
// and may ask for a change, but the person answers, every time. Nothing stands in for that answer: not Auto mode, not a program's approved
// plan, not a routine's standing grant, not a run with nobody watching.
// Pure: names, ids and arguments only, so the harness, the script runner, the grants check and the cards share one list.
// soul.save: who the agent is. connector.add_server: connects an MCP server, which may be a program run on this computer (it would sidestep the
// terminal switch), or an address that then receives what the agent sends it.
const IDS = new Set(['soul.save', 'connector.add_server'])

/** The settings (ids from app_settings) that only the person changes. */
export const PERSON_ONLY_SETTINGS = new Set([
  'yolo', //            Auto mode: work without asking
  'permSafe', //        what may run without asking, by tier
  'permAsk',
  'permDangerous',
  'browserControl', //  new powers
  'computerControl', // the whole desktop, not only the browser
  'mcpAllowActions', // other agents (Claude Code, ...) acting through /mcp
  'llmBaseUrl', //      where the conversation and the files go
  'decisionBaseUrl', // where the decision model reads the state of the work
  'searxngUrl', //      where searches go
  'workFolder', //      the one folder the agent may read, change and run commands in (it picks among the person's folders with app.folder_use)
])

/** A tool name (`soul_save`) or a capability id (`soul.save`), with the call's arguments (the setting's id for `app_set_setting`). */
export function personOnly(nameOrId, args) {
  const name = String(nameOrId ?? '')
  const id = name.includes('.') ? name : name.replace('_', '.') // a tool name becomes its id the way the registry does it
  if (id === 'capability.do') return personOnly(args?.id, args?.args) // naming it through the generic caller is the same call
  return IDS.has(id) || (id === 'app.set_setting' && PERSON_ONLY_SETTINGS.has(args?.id))
}
