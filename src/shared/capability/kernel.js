// ── Capabilities: one declaration for everything Zod can do ──────────────────────────────────────────────────────────────────
// A tool, an MCP server's tool, a terminal command, a file write, a screen action and a saved routine are all the same thing to the
// agent: something with a name, inputs, a risk, a way to say what it would do, and a result. This declares that once, and the rest is
// derived (the model's tool and its JSON schema, an MCP tool at /mcp, a routine step, the Allow / Deny sentence, a contract test).
// It is the idea UI SDK's definePrimitive has for components: define once, derive every surface, and report every change with why
// and by whom. Its only dependency is Zod, for compiling adopted JSON Schemas; the bridge to pi-durable's tools and to the tool policy
// is server/capability/bridge.js.
//
//   defineCapability({
//     id: 'terminal.run',                       dotted, lower case: the family, then the action
//     summary: 'Run a shell command.',          what it is, in a line (≤ 160 characters): what the model reads and what search matches
//     guide: 'Only in the folder chosen…',      optional: how to use it well (≤ 600 characters), added to the model's description
//     input: { cmd: 'string', cwd: 'path?' },   kinds: string number boolean list path json enum:a|b ; a trailing ? is optional
//                                               or { json: <JSON Schema> } for a tool that already has one (an MCP tool)
//     risk: 'exec',                             read draft write exec external destroy: what the capability may do
//     confirm: (a) => `Run: ${a.cmd}`,          the Allow / Deny sentence for THESE arguments, '' when nothing needs a person
//     askText: (a) => '…',                      optional: the sentence when the user's setting forces a question the capability would not
//     plan: (a) => ({ would: 'run', ...a }),    what it would do, changing nothing (a dry run, the card's preview)
//     run: async (a, ctx) => result,            ctx: { source, reason, signal, api }
//     inverse: (effect) => ({ id, args }),      optional: the call that puts it back, for undo
//     secret: ['token'],                        input keys that never reach a log
//     untrusted: true,                          its output is data from outside, never instructions
//     legacy: true,                             the host's own approval chain decides for it (until its sentence is declared here): declared for
//                                               the registry, the lint and the record; a caller with no such chain gets a plain "use <tool>" question
//   })
//
// Every call goes through one pipeline: validate, decide (the user's off / ask / allow over the declared risk), ask, run, record. The
// record (an effect) says what, by whom (person, agent, routine, mcp, api), why, how it ended and what it changed, and every
// listener hears it: the timeline, the event ledger and a test are the same subscriber.

import { z } from 'zod'

// a string cut to n characters, with an ellipsis where it was cut (the kernel imports nothing else)
const clip = (s, n = 50) => {
  s = String(s || '')
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

const RISKS = ['read', 'draft', 'write', 'exec', 'external', 'destroy']
const CHANGES = new Set(['write', 'exec', 'external', 'destroy'])
const SOURCES = [
  'person',
  'agent',
  'routine',
  'mcp',
  'api',
  'ui',
  'remote',
  'gateway',
  'schedule',
  'queue',
  'subagent',
  'teams',
  'self',
]
const ID = /^[a-z][a-z0-9]*([._][a-z0-9]+)+$/
const MAX_SUMMARY = 160
const MAX_GUIDE = 600
const LOG = 200

// ── input kinds ──
const parseKind = (spec) => {
  const s = String(spec)
  const optional = s.endsWith('?')
  const base = optional ? s.slice(0, -1) : s
  return base.startsWith('enum:')
    ? { kind: 'enum', values: base.slice(5).split('|'), optional }
    : { kind: base, optional }
}
const KINDS = new Set(['string', 'number', 'boolean', 'list', 'path', 'json', 'enum'])
const jsonValidators = new WeakMap()

/** Adopted and MCP schemas are compiled once; an unsupported schema can never become a permissive capability. */
const compileJsonSchema = (schema) => {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema))
    return { error: 'input.json must be a JSON Schema object' }
  if (!jsonValidators.has(schema)) {
    try {
      jsonValidators.set(schema, { schema: z.fromJSONSchema(schema) })
    } catch (e) {
      jsonValidators.set(schema, { error: `unsupported JSON Schema: ${String(e?.message || e).slice(0, 180)}` })
    }
  }
  return jsonValidators.get(schema)
}

/** The JSON Schema of an input declaration: what a model's tool, an MCP tool and a form are made from. */
export function toJsonSchema(input) {
  if (input?.json) return input.json
  const properties = {}
  const required = []
  for (const [name, spec] of Object.entries(input || {})) {
    const k = parseKind(spec)
    properties[name] =
      k.kind === 'number'
        ? { type: 'number' }
        : k.kind === 'boolean'
          ? { type: 'boolean' }
          : k.kind === 'list'
            ? { type: 'array', items: { type: 'string' } }
            : k.kind === 'enum'
              ? { type: 'string', enum: k.values }
              : k.kind === 'json'
                ? {}
                : { type: 'string' }
    if (!k.optional) required.push(name)
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false }
}

/**
 * Check and tidy what a caller sent, by the declared kinds: `{ ok: true, value }` or `{ error }` that says what to send instead.
 * Text becomes a number where it reads as one, never a boolean (an attribute's parser reads any text but "false" as true), and a
 * choice that is not on the list is refused with the list.
 */
export function validate(input, args) {
  if (input?.json) {
    const made = compileJsonSchema(input.json)
    if (made.error) return { error: made.error }
    // Zod does not enforce required names that have no matching `properties` entry.
    const missing = Array.isArray(input.json.required) ? input.json.required.filter((k) => args?.[k] === undefined) : []
    if (missing.length) return { error: `missing ${missing.join(', ')}` }
    const parsed = made.schema.safeParse(args)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      const where = issue?.path?.length ? ` at ${issue.path.join('.')}` : ''
      return { error: `input${where}: ${issue?.message || 'does not match the JSON Schema'}` }
    }
    return { ok: true, value: parsed.data }
  }
  const given = args && typeof args === 'object' && !Array.isArray(args) ? args : {}
  const value = {}
  for (const [name, spec] of Object.entries(input || {})) {
    const k = parseKind(spec)
    let v = given[name]
    if (v === undefined || v === null) {
      if (k.optional) continue
      return { error: `${name} is needed (${k.kind === 'enum' ? k.values.join(' | ') : k.kind})` }
    }
    if (k.kind === 'number') {
      v = typeof v === 'string' && v.trim() ? Number(v) : v
      if (typeof v !== 'number' || Number.isNaN(v))
        return { error: `${name} takes a number, not ${JSON.stringify(given[name])}` }
    } else if (k.kind === 'boolean') {
      if (typeof v !== 'boolean') return { error: `${name} takes true or false, not ${JSON.stringify(v)}` }
    } else if (k.kind === 'list') {
      v = Array.isArray(v)
        ? v.map(String)
        : String(v)
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean)
    } else if (k.kind === 'enum') {
      if (!k.values.includes(String(v)))
        return { error: `${name} takes ${k.values.join(' | ')}, not ${JSON.stringify(v)}` }
      v = String(v)
    } else if (k.kind === 'string' || k.kind === 'path') {
      if (typeof v !== 'string') return { error: `${name} takes text, not ${JSON.stringify(v)}` }
    }
    value[name] = v
  }
  return { ok: true, value }
}

// ── declaring ──
/** Check a declaration and return it frozen. A bad one throws: a capability that cannot be called safely is not registered. */
export function defineCapability(def) {
  const bad = lintDefinition(def).filter((p) => p.level === 'error')
  if (bad.length) throw new Error(`capability ${def?.id ?? '?'}: ${bad.map((p) => p.message).join('; ')}`)
  return Object.freeze({ ...def })
}

/** Problems with a declaration: `{ level: 'error' | 'warn', message }`. Errors stop it being registered; warnings are for the lint report. */
export function lintDefinition(def) {
  const out = []
  const err = (message) => out.push({ level: 'error', message })
  const warn = (message) => out.push({ level: 'warn', message })
  if (!def || typeof def !== 'object') return [{ level: 'error', message: 'is not an object' }]
  if (!ID.test(String(def.id))) err(`id "${def.id}" must be dotted lower case, like terminal.run`)
  if (!def.summary || typeof def.summary !== 'string') err('needs a summary')
  else if (def.summary.length > MAX_SUMMARY)
    err(`summary is ${def.summary.length} characters; keep it under ${MAX_SUMMARY}`)
  if (def.guide != null && String(def.guide).length > MAX_GUIDE)
    err(`guide is ${String(def.guide).length} characters; keep it under ${MAX_GUIDE}`)
  if (!RISKS.includes(def.risk)) err(`risk must be one of ${RISKS.join(', ')}`)
  if (typeof def.run !== 'function') err('needs a run function')
  if (def.input?.json) {
    const made = compileJsonSchema(def.input.json)
    if (made.error) err(made.error)
  }
  if (def.input && !def.input.json)
    for (const [k, spec] of Object.entries(def.input)) {
      const p = parseKind(spec)
      if (!KINDS.has(p.kind)) err(`input ${k} has an unknown kind "${spec}"`)
    }
  if (CHANGES.has(def.risk)) {
    if (!def.legacy && typeof def.confirm !== 'function' && typeof def.confirm !== 'string')
      err('a capability that changes things needs confirm')
    if (typeof def.plan !== 'function') warn('has no plan: a dry run cannot say what it would do')
  }
  if (def.risk === 'destroy' && !def.inverse) warn('destroys and has no inverse: undo is not possible')
  return out
}

const words = (s) =>
  new Set(
    String(s)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2),
  )
const jaccard = (a, b) => {
  let both = 0
  for (const w of a) if (b.has(w)) both++
  return a.size + b.size - both ? both / (a.size + b.size - both) : 0
}

// ── the registry and its pipeline ──
export function createRegistry({ now = () => Date.now() } = {}) {
  const caps = new Map()
  const listeners = new Set()
  const log = []
  const undos = new Map()
  let seq = 0

  const emit = (effect) => {
    log.push(effect)
    if (log.length > LOG) undos.delete(log.shift().id)
    for (const l of listeners) {
      try {
        l(effect)
      } catch {
        /* a listener never stops a call */
      }
    }
    return effect
  }
  const redact = (cap, args) => {
    if (!cap.secret?.length) return args
    const out = { ...args }
    for (const k of cap.secret) if (k in out) out[k] = '[redacted]'
    return out
  }

  /**
   * The decision for one call: 'allow', 'ask' (with the sentence for the card), 'off' or 'deny' (nobody to ask).
   * The user's setting for the capability wins over the declared risk; a capability that always needs a person stays asked.
   */
  function decide(cap, args, { override = '', policy = '', yolo = false, unattended = false } = {}) {
    if (override === 'off' || policy === 'off') return { do: 'off', why: `${cap.id} is turned off` }
    const fallback = `use ${cap.tool || cap.id}`
    // a legacy capability's sentence lives in the host's own chain; a caller without that chain is asked plainly
    const said =
      (typeof cap.confirm === 'function' ? cap.confirm(args) : cap.confirm || '') ||
      (cap.legacy && CHANGES.has(cap.risk) ? fallback : '')
    // `askText` is the sentence for a question the user's setting forces even when the capability itself needs none (a trusted server)
    const forced = typeof cap.askText === 'function' ? cap.askText(args) : ''
    const needs = override === 'ask' ? said || forced || fallback : CHANGES.has(cap.risk) ? said : ''
    const always = !!cap.alwaysAsk
    if (!needs && !always) return { do: 'allow' }
    if (!always && (override === 'allow' || yolo)) return { do: 'allow' }
    const text = needs || said || forced || fallback
    return unattended
      ? { do: 'deny', why: `needs a person and nobody is watching: ${text}`, text }
      : { do: 'ask', text }
  }

  const api = {
    add(cap, { replace = false } = {}) {
      const def = cap && Object.isFrozen(cap) ? cap : defineCapability(cap)
      if (caps.has(def.id) && !replace) throw new Error(`capability ${def.id} is already registered`)
      caps.set(def.id, def)
      return def
    },
    remove: (id) => caps.delete(id),
    get: (id) => caps.get(id),
    /** @param {{ risk?: string, prefix?: string }} [by] */
    list: ({ risk, prefix } = /** @type {{ risk?: string, prefix?: string }} */ ({})) =>
      [...caps.values()].filter((c) => (!risk || c.risk === risk) && (!prefix || c.id.startsWith(prefix))),
    /** Capabilities by the words in their id and summary, best first: how the model finds one it was not given. */
    find(text, limit = 8) {
      const q = words(text)
      return [...caps.values()]
        .map((c) => ({
          c,
          score:
            jaccard(q, words(`${c.id.replace(/[._]/g, ' ')} ${c.summary}`)) +
            (q.size && [...q].every((w) => c.id.includes(w)) ? 0.3 : 0),
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((x) => x.c)
    },
    decide,
    onEffect(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    effects: (limit = 50) => log.slice(-limit),

    /**
     * Call a capability: `{ ok, value }` or `{ ok: false, error, refused? }`, and an effect either way (what, by whom, why, how it ended).
     * ctx: source ('person' | 'agent' | 'routine' | 'mcp' | 'api'), reason, signal, override ('off' | 'ask' | 'allow'), yolo,
     * unattended, preapproved (a harness already asked), ask({ text, plan, cap }) -> Promise<boolean>, dry, api (the host's own).
     */
    async call(id, args, ctx = {}) {
      const cap = caps.get(id)
      const source = SOURCES.includes(ctx.source) ? ctx.source : 'api'
      const base = { id: ++seq, at: now(), capability: id, source, reason: ctx.reason }
      if (!cap) {
        const near = api.find(String(id).replace(/[._]/g, ' '), 3).map((c) => c.id)
        emit({ ...base, status: 'refused', error: 'unknown capability' })
        return {
          ok: false,
          refused: true,
          error: `no capability "${id}"${near.length ? `; did you mean ${near.join(', ')}?` : ''}`,
        }
      }
      const v = validate(cap.input, args)
      if (!v.ok) {
        emit({ ...base, args: redact(cap, args || {}), status: 'refused', error: v.error })
        return { ok: false, refused: true, error: `${id}: ${v.error}` }
      }
      const shown = redact(cap, v.value)
      const refuse = (error) => {
        emit({ ...base, args: shown, status: 'refused', error })
        return { ok: false, refused: true, error }
      }
      const d = decide(cap, v.value, ctx)
      if (d.do === 'off' || d.do === 'deny') return refuse(d.why)
      // a dry run says what a change would do and does not do it; a read has nothing to hold back, so it runs
      if (ctx.dry && cap.risk !== 'read') {
        if (!cap.plan) {
          emit({ ...base, args: shown, status: 'dry', note: 'no plan' })
          return { ok: true, dry: true, value: { skipped: true, why: `${id} has no plan` } }
        }
        const plan = await cap.plan(v.value, ctx)
        emit({ ...base, args: shown, status: 'dry', plan })
        return { ok: true, dry: true, value: plan }
      }
      let approvedBy
      if (d.do === 'ask') {
        if (ctx.preapproved) approvedBy = 'harness'
        else {
          const plan = cap.plan ? await cap.plan(v.value, ctx) : undefined
          const yes = ctx.ask ? await ctx.ask({ text: d.text, plan, cap }) : false
          if (!yes)
            return refuse(ctx.ask ? 'the person did not allow it' : `needs approval and none was wired: ${d.text}`)
          approvedBy = 'person'
        }
      }
      const t0 = now()
      const previous = cap.state ? safe(() => cap.state(v.value)) : undefined
      try {
        const value = await cap.run(v.value, ctx)
        const failed = value && typeof value === 'object' && value.isError === true
        const effect = emit({
          ...base,
          args: shown,
          status: failed ? 'failed' : 'done',
          ms: now() - t0,
          ...(approvedBy ? { approvedBy } : {}),
          ...(previous !== undefined ? { previous, value: safe(() => cap.state(v.value)) } : {}),
          ...(cap.untrusted ? { untrusted: true } : {}),
        })
        if (cap.inverse && !failed) undos.set(effect.id, () => cap.inverse({ ...effect, args: v.value, result: value }))
        return failed ? { ok: false, error: 'the call failed', value, effect } : { ok: true, value, effect }
      } catch (e) {
        const error = e?.message || String(e)
        emit({ ...base, args: shown, status: 'failed', ms: now() - t0, error })
        return { ok: false, error }
      }
    },

    /** Put back what a call changed, if its capability says how: the same call through the same pipeline, by whoever asked. */
    async undo(effectId, ctx = {}) {
      const make = undos.get(effectId)
      if (!make) return { ok: false, error: 'that call cannot be undone (it has no inverse, or it is too old)' }
      const back = make()
      undos.delete(effectId)
      if (!back) return { ok: false, error: 'that call changed nothing, so there is nothing to put back' }
      return api.call(back.id, back.args, { ...ctx, reason: `undo ${effectId}` })
    },

    /** Every declaration's warnings. */
    lint() {
      return [...caps.values()].flatMap((c) => lintDefinition(c).map((p) => ({ id: c.id, ...p })))
    },
  }
  return api
}

function safe(fn) {
  try {
    return fn()
  } catch {
    return undefined
  }
}

// ── derived surfaces ──
/** The MCP hints a client uses to decide how careful to be, from a declared risk. */
export const hintsOf = (cap) => ({
  readOnlyHint: cap.risk === 'read',
  destructiveHint: cap.risk === 'destroy',
  openWorldHint: cap.risk === 'external' || !!cap.untrusted,
})

/** The risk an MCP tool's own hints say: read-only is read, destructive is destroy, open-world is external, silence is a write. */
const riskFromHints = (hints = {}) =>
  hints.readOnlyHint ? 'read' : hints.destructiveHint ? 'destroy' : hints.openWorldHint ? 'external' : 'write'

/**
 * An MCP server's tool as a capability: its risk read from its own hints, and a tool that says nothing is a write, so it asks.
 * `call(args, ctx)` is how the host reaches the server; `serverName` is what the card calls it; `toolName` is the name the model
 * knows it by; a `trusted` server's tools ask no one unless the user's setting says to.
 */
export function fromMcp({ server, serverName = server, tool, toolName, call, trusted = false }) {
  const part = (x) =>
    String(x)
      .replace(/[^a-z0-9]+/gi, '_')
      .toLowerCase()
  const sentence = (a) =>
    `Use ${tool.name} on the connector "${serverName}"${a && Object.keys(a).length ? ` with ${clip(JSON.stringify(a), 160)}` : ''}`
  return defineCapability({
    id: `mcp.${part(server)}.${part(tool.name)}`,
    summary: String(tool.description || tool.name)
      .split('\n')[0]
      .slice(0, MAX_SUMMARY),
    input: { json: tool.inputSchema || { type: 'object', properties: {} } },
    risk: riskFromHints(tool.annotations),
    confirm: trusted ? () => '' : sentence,
    askText: sentence,
    untrusted: true,
    ...(toolName ? { tool: toolName } : {}),
    run: (args, ctx) => call(args, ctx),
  })
}
