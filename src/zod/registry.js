// The app's existing capability registry, seen as the capabilities of the ZOD object.
// Every call still goes through registry.call (validation, the user's off/ask/allow setting, approval, the effect record),
// so moving the app toward the one-object model never loosens a rule: the object is a new face on the same kernel.

import { toJsonSchema } from '../shared/capability/kernel.js'

const FORBIDDEN = new Set(['__proto__', 'constructor', 'prototype'])

// A capability that was a tool answers { output: [{ type: 'text', text }], isError }: to a program that is the value (JSON read back) or an error.
const plain = (v) => {
  if (!v || typeof v !== 'object' || !Array.isArray(v.output)) return v
  const text = v.output.map((o) => o?.text ?? '').join('\n')
  let body = text
  try {
    body = JSON.parse(text)
  } catch {
    /* plain text stays text */
  }
  if (v.isError) throw new Error(typeof body === 'string' ? body : body?.error || 'the call failed')
  return body
}

/**
 * `zod.capabilities.<family>.<action>(args)` for every registered capability.
 * @param {{ list: () => any[], call: (id: string, args: any, ctx?: any) => Promise<any> }} registry
 * @param {object} [ctx] passed to every call (source, reason, signal ...)
 */
export function capabilitiesFromRegistry(registry, ctx = { source: 'agent' }) {
  const tree = {}
  for (const cap of registry.list()) {
    const parts = cap.id.split('.')
    if (parts.some((p) => FORBIDDEN.has(p))) continue
    let node = tree
    for (const p of parts.slice(0, -1)) node = node[p] ??= {}
    // The kernel answers { ok, value } or { ok: false, error, refused }; plain JavaScript returns the value or throws.
    const call = async (args = {}) => {
      const r = await registry.call(cap.id, args, ctx)
      if (r?.ok === false)
        throw Object.assign(new Error(r.error || `${cap.id} failed`), { refused: r.refused === true })
      return plain(r && 'value' in r ? r.value : r)
    }
    // The real contract, so an AI reads what the capability is and does, not the wrapper above: what it says it is, what it takes,
    // how risky it is, and the code that runs (a connector's closure that calls out is still shown as it is).
    call.contract = {
      id: cap.id,
      summary: cap.summary,
      ...(cap.guide ? { guide: cap.guide } : {}),
      risk: cap.risk,
      input: toJsonSchema(cap.input),
      ...(cap.secret?.length ? { secret: cap.secret } : {}),
      ...(cap.untrusted ? { untrusted: true } : {}),
    }
    call.doc = `${cap.summary || ''} [risk: ${cap.risk}]`.trim()
    call.script = `// capability ${cap.id}: ${JSON.stringify(call.contract)}\nrun: ${cap.run.source ?? String(cap.run)}`
    node[parts.at(-1)] = call
  }
  return tree
}
