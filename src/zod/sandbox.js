// Execution for a privileged host: the object's `execute` and `compile`, built on what the app already has.
//   actions   run as `zod` programs in the script sandbox (no fs, network, imports or eval), PLANNED first: the person is asked
//             about the effects the plan found (what would happen), not about code, and the real run is bound to that plan.
//   extensions are registered as capabilities, so they go through the same kernel as everything else (validation, the user's
//             off/ask/allow, approval, the effect record), and a sandboxed script can call them as zod.code.<name>(args).
// No new security or orchestration system: this only connects the object to the sandbox and the registry.

import { keyOf, runScript } from '../server/capability/script.js'
import { defineCapability, toJsonSchema } from '../shared/capability/kernel.js'

const ANY_OBJECT = { json: { type: 'object', additionalProperties: true } }

/**
 * @param {any} reg a capability registry
 * @param {{ ask?: (q: { text: string, effect?: any }) => Promise<boolean> | boolean, source?: string }} [opts]
 *   ask: how a person is asked about an effect (the host's approval UI); without it nothing that changes anything runs
 */
export function sandboxHost(reg, { ask, source = 'agent' } = {}) {
  /** plan, ask about the effects, then run for real bound to that plan -> the script's value, or a thrown error */
  async function runApproved(code, { input, signal, why } = {}) {
    const plan = await runScript({ code, reg, mode: 'plan', input, signal, source, why })
    if (!plan.ok) throw new Error(plan.error)
    for (const effect of plan.effects) {
      const cap = reg.get(effect.id)
      const said = (typeof cap?.confirm === 'function' ? cap.confirm(effect.args) : cap?.confirm) || effect.id
      if (!(await ask?.({ text: said, effect }))) throw new Error(`not approved: ${said}`)
    }
    const real = await runScript({
      code,
      reg,
      mode: 'real',
      input,
      signal,
      source,
      why,
      approved: new Set(plan.effects.map((e) => keyOf(e.id, e.args))),
    })
    if (!real.ok) throw new Error(real.error)
    return real.value
  }

  const extensionFor = (id, script) => {
    if (!/^code(\.[a-z][a-z0-9_]*)+$/.test(id))
      throw new Error(`extension names are lower_snake_case, like code.stock_value, not ${id}`)
    const summary = `Extension (sandboxed script): ${script
      .split('\n')[0]
      .replace(/^\/\/\s*/, '')
      .slice(0, 100)}`
    reg.add(
      defineCapability({
        id,
        summary,
        input: ANY_OBJECT,
        risk: 'exec', // unknown code: a person is asked unless they have allowed it
        confirm: () => `Run the extension ${id}`,
        run: (args, ctx) => runApproved(script, { input: args, signal: ctx?.signal, why: id }),
      }),
      { replace: true },
    )
    const fn = async (args = {}) => {
      const r = await reg.call(id, args, { source, ask: ({ text, plan }) => ask?.({ text, plan }) })
      if (!r.ok) throw new Error(r.error || `${id} failed`)
      return r.value
    }
    fn.doc = `${summary} [risk: exec]`
    fn.script = script // its source is the program itself
    fn.contract = { id, summary, risk: 'exec', input: toJsonSchema(ANY_OBJECT) }
    return fn
  }

  return {
    execute: (code, _zod, { signal } = {}) => runApproved(code, { signal }),
    compile(code, _zod, path = '') {
      const [root, ...rest] = path.split('.')
      if (root === 'state') return JSON.parse(code) // data, not code
      if (root === 'code' && rest.length) return extensionFor(path, code) // a program: sandboxed, in the registry
      throw new Error(`only code.* (a sandboxed script) and state.* (JSON) can be extended here, not ${path}`)
    },
  }
}
