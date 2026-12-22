// ── Capabilities on the server: pi-durable's tools, Zod's tool policy, and the one registry ──────────────────────────────────────
// The kernel (shared/capability/kernel.js) knows nothing about pi, the model or the policy store. This is where they meet:
//   toTool(cap)            a capability as the model's tool (its tool name, or the id with _ for .), its call going through the pipeline
//   adopt(tool, { risk })  a tool that already exists, as a capability, with no rewrite (its own schema and execute stay as they are)
//   approvalOf(name, args) the Allow / Deny sentence a capability needs, for the harness's approvalFor hook, or ''
// The user's per-tool setting (Connectors: off / ask / allow) is the override; the declared risk is only the default.
import { defineTool, Type } from '../../engine/define.js'
import { createRegistry, defineCapability, toJsonSchema } from '../../shared/capability/kernel.js'
import { readCallAuthority } from '../../shared/tool-authority.js'
import { policyOf } from '../agent/tool-policy.js'

/** Marks a tool the registry already governs, so wrapping everything once more leaves it alone (an enumerable symbol survives `{ ...tool }`). */
export const GOVERNED = Symbol.for('zod.capability.governed')

/** The one registry of this process. A chat worker and the hub each have their own; they register the same declarations. */
export const registry = createRegistry()
const kernelCall = registry.call.bind(registry)
registry.call = (id, args, ctx = {}) => {
  const cap = registry.list().find((item) => item.id === id)
  const policy = cap ? policyOf(cap.tool || nameOf(cap.id)) : ''
  return kernelCall(id, args, { ...ctx, policy })
}

const nameOf = (id) => id.replace(/\./g, '_')

export async function callCapability(
  cap,
  args,
  { name, ctx = {}, api = ctx.api, context = ctx.context, reg = registry } = {},
) {
  const authority = await readCallAuthority(api, name, context)
  return reg.call(cap.id, args, {
    ...ctx,
    source: authority?.source || ctx.source || 'agent',
    reason: authority?.reason || ctx.reason,
    signal: api?.signal || context?.abortSignal || ctx.signal,
    override: ctx.override ?? (cap.override?.() || policyOf(cap.tool || nameOf(cap.id))),
    policy: policyOf(cap.tool || nameOf(cap.id)),
    preapproved: authority?.preapproved === true || (!authority && ctx.preapproved === true),
    authority,
    api,
    context,
  })
}

/** The model's view of a capability: a tool whose every call goes through the pipeline and leaves an effect. */
export function toTool(cap, reg = registry) {
  const name = cap.tool || nameOf(cap.id)
  const tool = defineTool({
    name,
    replay: cap.risk === 'read' ? 'safe' : 'unsafe',
    description: cap.guide ? `${cap.summary} ${cap.guide}` : cap.summary,
    parameters: Type.Unsafe(toJsonSchema(cap.input)),
    async execute(args, /** @type {any} */ api, /** @type {any} */ context) {
      const r = await callCapability(cap, args, { name, api, context, reg })
      const body = r.ok ? r.value : (r.value ?? { error: r.error })
      const out = typeof body === 'string' ? body : JSON.stringify(body)
      return { output: [{ type: /** @type {const} */ ('text'), text: out }], isError: !r.ok }
    },
  })
  return { ...tool, [GOVERNED]: true }
}

/**
 * An existing tool as a capability, so it joins the registry, the policy, the effect record and the lint without being rewritten.
 * `risk` is what it really does; `confirm` is the card's sentence (text, or a function of the arguments, '' when nothing needs asking).
 */
/** @param {{ risk: string, confirm?: any, askText?: any, legacy?: boolean, state?: Function, override?: () => string, id?: string, summary?: string, plan?: Function, inverse?: Function, untrusted?: boolean, run?: Function }} opts */
export function adopt(tool, opts) {
  const { risk, confirm, askText, legacy, id, summary, plan, inverse, state, untrusted, override, run } = opts
  return defineCapability({
    id: id || tool.name.replace('_', '.'),
    summary: String(summary || tool.description || tool.name)
      .split('\n')[0]
      .slice(0, 160),
    input: { json: tool.parameters || { type: 'object', properties: {} } },
    risk,
    confirm,
    askText: askText || undefined,
    legacy: legacy || undefined,
    plan: plan || undefined,
    inverse: inverse || undefined,
    state: state || undefined,
    untrusted: untrusted || undefined,
    override: override || undefined,
    run:
      run ||
      Object.assign(
        async (args, ctx) => tool.execute(args, ctx?.api, ctx?.context, ctx),
        { source: String(tool.execute) }, // what an agent reads as the code behind it: the tool's own, not this bridge
      ),
    tool: tool.name,
  })
}

/** Execute an existing tool through its capability, including policy, approval and the effect record. */
export async function callTool(name, args, ctx = {}, reg = registry) {
  const cap = reg.list().find((c) => c.tool === name || nameOf(c.id) === name)
  if (!cap) return { ok: false, refused: true, error: `no capability for tool "${name}"` }
  return callCapability(cap, args, { name, ctx, reg })
}

/** The sentence the Allow / Deny card shows for a capability's tool call, or '' when it needs no one (the harness's approvalFor hook). */
export function approvalOf(name, args = {}, reg = registry) {
  const cap = reg.list().find((c) => nameOf(c.id) === name || c.tool === name)
  if (!cap) return ''
  const d = reg.decide(cap, args, { override: policyOf(name) })
  return d.do === 'ask' ? d.text : ''
}

/**
 * Adopt a tool and return it governed: the same tool (its own schema and execute), but every call now goes through the registry, so it
 * follows the user's setting, asks by its declared risk and leaves an effect. Nothing about how the tool works changes.
 */
// What a model reads back from one tool call is capped: a long result is most of what a chat costs, since every later step re-reads it.
// A script gets the whole value (it never reaches the model), and a tool that pages by itself is left alone.
export const RESULT_CAP = 8000
const PAGED = /^(web_fetch|file_read|fs_read|terminal_(read|run)|routine_run)$/
export function capResult(name, value, cap = RESULT_CAP) {
  if (PAGED.test(name) || !Array.isArray(value?.output)) return value
  let cut = false
  const output = value.output.map((o) => {
    if (o?.type !== 'text' || typeof o.text !== 'string' || o.text.length <= cap) return o
    cut = true
    const head = Math.floor(cap * 0.75),
      tail = cap - head
    return {
      ...o,
      text: `${o.text.slice(0, head)}\n…[${o.text.length - cap} characters left out to save tokens: ask for less or use routine_run]…\n${o.text.slice(-tail)}`,
    }
  })
  return cut ? { ...value, output } : value
}

export function govern(tool, opts, reg = registry) {
  const cap = reg.add(adopt(tool, opts), { replace: true })
  return {
    ...tool,
    [GOVERNED]: true,
    async execute(args, /** @type {any} */ api, /** @type {any} */ context) {
      const r = await callCapability(cap, args, { name: tool.name, api, context, reg })
      if (r.value && typeof r.value === 'object' && 'output' in r.value) return capResult(tool.name, r.value) // the tool's own result, capped
      return {
        output: [{ type: /** @type {const} */ ('text'), text: JSON.stringify({ error: r.error }) }],
        isError: true,
      }
    },
  }
}
