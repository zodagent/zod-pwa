// ── The terminal family, on the capability kernel ────────────────────────────────────────────────────────────────
// terminal_* keep their own schemas and code. What moves here is what used to be said in
// three places (the tool, the approvalFor hook in extras.js, and the person's setting): what each one MAY DO, as a risk, and the
// sentence the Allow / Deny card shows. The sentences are still written by terminalApproval, so a card reads the
// same as before; what changed is that they hang off the declaration, every call is recorded as an effect, and the harness asks the
// declaration instead of a hand-kept list of tool-name prefixes.
import { terminalApproval, terminalTools } from '../agent/terminal.js'
import { adopt, approvalOf, govern, registry } from './bridge.js'

// what a change would do, without doing it: the card's own sentence (for a write, with the lines it adds and removes)
const would = (said) => (a, name) => ({ would: said(name, a) || `${name} ${JSON.stringify(a).slice(0, 120)}` })
const term = (risk, id) => ({
  risk,
  id,
  confirm: (a, name) => terminalApproval(name, a),
  plan: would(terminalApproval),
})

const read = (id) => ({ risk: 'read', id })

// tool name -> what it may do. A read needs no one; a write, a command or a delete asks (a read-only command asks no one: its
// confirm sentence is '' then). An undeclared tool is a mistake the contract test catches, and it asks until someone declares it.
export const DECLARED = {
  terminal_run: term('exec', 'terminal.run'),
  terminal_start: term('exec', 'terminal.start'),
  terminal_write: term('exec', 'terminal.write'),
  terminal_stop: term('write', 'terminal.stop'),
  terminal_wait: read('terminal.wait'),
  terminal_read: read('terminal.read'),
  terminal_list: read('terminal.list'),
}

const optsFor = (tool) => {
  const d = DECLARED[tool.name]
  if (!d)
    return {
      risk: 'write',
      id: `undeclared.${tool.name.replace(/[^a-z0-9]+/g, '_')}`,
      confirm: () => `use ${tool.name}`,
    }
  return {
    ...d,
    ...(d.confirm ? { confirm: (a) => d.confirm(a, tool.name) } : {}),
    ...(d.plan ? { plan: (a) => d.plan(a, tool.name) } : {}),
  }
}

const governAll = (tools) => tools.map((t) => govern(t, optsFor(t)))

// the declarations are in the registry from the first import, so the harness can ask about a call before any tool is built
for (const tool of terminalTools()) registry.add(adopt(tool, optsFor(tool)), { replace: true })

/** The same tools as terminalTools(), every call now going through the registry. */
export const governedTerminal = () => governAll(terminalTools())

/** Whether the declaration knows this tool: the harness asks only these (the rest of extraApprovalFor is for the other families). */
export const isFamily = (name) => name in DECLARED
/** The card's sentence for a terminal call, or '' when nothing in it needs a person. */
export const familyApproval = (name, args) => approvalOf(name, args)
