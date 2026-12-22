// ── routine_run: a short program against `zod`, planned before it is approved and bound to the plan when it runs ───────────────────
// The model writes a few lines of JavaScript against one object, `zod`, generated from the capability registry (every declared
// capability is zod.<family>.<name>(args)). A task that took one tool call per turn (list the late orders, then draft a mail for
// each) is one program with a loop.
//
//   plan   run the script with REAL reads and RECORDED changes: a read runs, a change is written down and answered with a stand-in
//          ({ planned: true }). The result is the list of what the script would do, from the real data, so a loop is as long as
//          it really is. The person approves that list (effects, not code).
//   real   run it again, every call through the capability kernel (the user's settings, validation, the effect record). A change
//          runs only if it was in the approved list; one that was not is refused, so what the person approved is all that can happen,
//          even if the data moved between the two runs.
//
// Every call goes through the same kernel as a direct tool call, so the sandbox (script-worker.js) only needs to keep a script from
// having more than `zod`. A script has no fs, network, imports or eval, a call budget, a time limit and a size limit on its answer.
import { createHash } from 'node:crypto'
import { toJsonSchema } from '../../shared/capability/kernel.js'
import { personOnly } from '../../shared/person-only.js'
import { canonicalValue, toolAllowed } from '../../shared/tool-authority.js'
import { policyOf } from '../agent/tool-policy.js'
import { startScriptExecutor } from '../core/script-process.js'
import { registry } from './bridge.js'
import { toolNameOf } from './meta-tools.js'

export const LIMITS = {
  planMs: 30_000,
  realMs: 600_000, // long enough for a question to the person (120 s) and a sub-agent's work
  calls: 200,
  answerChars: 20_000,
  syncMs: 1_000,
  depth: 3,
}

// zod.routines.call({ name, input }): one routine's function calls another's, a plain call of the other file's function. Where routines live
// is the host's to say (the schedules part sets this when it starts), so this module knows nothing about their files.
const ROUTINE_CALL = 'routines.call'
let routineLookup = null
/** `fn(name) -> { id, script } | null`: a routine by its id; `script` is the sandbox body that runs it (shared/routine.js routineBody). */
export const setRoutineLookup = (fn) => {
  routineLookup = fn
}

/** What a script's text is bound to: the same words, the same hash. */
const hashScript = (code) =>
  createHash('sha256')
    .update(String(code ?? '').trim())
    .digest('hex')

// a stand-in id a plan hands back; a later call that depends on one cannot be run for real in a plan
const hasStandIn = (v) =>
  typeof v === 'string'
    ? v.startsWith('planned-')
    : v && typeof v === 'object'
      ? Object.values(v).some(hasStandIn)
      : false

/** What makes two effects the same effect: the capability and its arguments, in any key order. */
export const keyOf = (id, args) => `${id} ${JSON.stringify(canonicalValue(args ?? {}))}`

// What the common calls hand back to a script (the tools do not declare it): zod.help('web') shows it next to the arguments, so a
// script is written against the real shape and not a guess. Checked against each tool's own result.
const RETURNS = {
  'web.fetch': '{ status, url, type, title?, links?, text, length }; errors fail',
  'web.search': '{ engine, results: [{ title, url, snippet }] }',
  'file.read': '{ name, type, size, text, length, more? }; file = attached/made id',
  'file.write': '{ saved, size, download, path, note }; downloadable file',
}

/** `({ status?: string }) → read: List orders.` The one line of help a model needs for a call. */
export function signatureOf(cap) {
  const schema = toJsonSchema(cap.input)
  const props = schema.properties || {}
  const arg = Object.entries(props)
    .map(
      ([k, v]) =>
        `${k}${schema.required?.includes(k) ? '' : '?'}: ${v.enum ? v.enum.map((e) => JSON.stringify(e)).join(' | ') : v.type === 'array' ? `${v.items?.type || 'any'}[]` : v.type || 'any'}`,
    )
    .join(', ')
  const gives = RETURNS[cap.id] ? ` Returns ${RETURNS[cap.id]}.` : ''
  // a capability with free-form input names its arguments in its summary as { name, other? }: show those, not an empty pair of braces
  const named = arg || /\{\s*([^{}]{2,80}?)\s*\}/.exec(cap.summary || '')?.[1] || ''
  return `({ ${named} }) → ${cap.risk}: ${cap.summary}${gives}`
}

const finishScriptMessage = (m, finish) => {
  if (m.error != null) return finish({ ok: false, error: m.error })
  if (m.value != null && m.value.length > LIMITS.answerChars)
    return finish({
      ok: false,
      error: `the answer is ${m.value.length} characters (limit ${LIMITS.answerChars}): return less`,
    })
  return finish({ ok: true, logs: m.logs, value: m.value === undefined ? undefined : JSON.parse(m.value) })
}

/**
 * Run a script. mode 'plan' or 'real'; `approved` is the set of keyOf()s the person approved (real mode); `ask(q) -> bool` is how a
 * change outside it could still be approved on the spot (without it, it is refused). -> { ok, value | error, effects, changes, calls }
 */
/** @typedef {{ id: string, tool?: string, args: any }} Effect */
export function runScript(
  /** @type {{ code: string, reg?: any, mode: string, approved?: Set<string>, ask?: (q: { text: string }) => Promise<boolean> | boolean, timeoutMs?: number, api?: any, signal?: any, source?: string, why?: string, alsoAllow?: (e: Effect) => Promise<boolean> | boolean, onEvent?: (e: any) => void, input?: any, depth?: number, chain?: string[], routineHashes?: Record<string, string>, tools?: string[] | null, readOnly?: boolean, authority?: any }} */ {
    code,
    reg = registry,
    mode,
    approved = new Set(),
    ask,
    timeoutMs,
    api,
    context,
    signal = api?.signal,
    source = 'agent',
    why = '',
    alsoAllow,
    onEvent,
    input,
    depth = 0,
    chain = [],
    routineHashes = null,
    tools = null,
    readOnly = false,
    authority = null,
  },
) {
  return new Promise((resolve) => {
    const named = reg
      .list()
      .map((c) => [c, toolNameOf(c)])
      .filter(([, tool]) => !/^(script_|capability_|routine_)/.test(tool) && toolAllowed(tools, tool))
    const help = Object.fromEntries(named.map(([c]) => [c.id, signatureOf(c)]))
    if (routineLookup && depth < LIMITS.depth)
      help[ROUTINE_CALL] =
        '({ name: string, input?: any }) → exec: call another routine (its function, with this input)'
    const ids = Object.keys(help)
    const worker = startScriptExecutor()
    const effects = [] // plan: what it would change
    const changes = [] // real: what it did change
    const nested = [] // the routines this script called (and the ones they called): [{ id, title, hash }]
    let untrusted = false
    const planCall = (cap, args, tool, touches) => {
      if (mode !== 'plan' || (!touches && !hasStandIn(args))) return null
      const dependsOnPlan = hasStandIn(args)
      if (touches) effects.push({ id: cap.id, tool, risk: cap.risk, args, dependsOnPlan })
      return { value: JSON.stringify({ planned: true, exitCode: 0, output: '', id: `planned-${effects.length}` }) }
    }
    const approval = async (cap, args, tool, set) => {
      // what only the person may decide: a program may do it only when the person answers on the spot (`ask`); never from a plan's approved
      // list or a grant (person-only.js)
      const mine = personOnly(cap.id, args)
      if (!mine && approved.has(keyOf(cap.id, args))) return true
      if (cap.risk === 'draft' && set !== 'ask' && !cap.alwaysAsk) return false
      if (!mine && alsoAllow && (await alsoAllow({ id: cap.id, tool, args }))) return true
      const said = typeof cap.confirm === 'function' ? cap.confirm(args) : cap.confirm
      if (ask && (await ask({ text: `Not in the plan you approved: ${said || tool}` }))) return true
      const error = mine
        ? `${cap.id} is changed only by the person, not by a program`
        : `${cap.id} was not in the plan the person approved`
      changes.push({ id: cap.id, args, ok: false, error })
      return error
    }
    const prepareCall = async (m) => {
      const cap = reg.get(m.id)
      if (!cap || !help[m.id]) return { error: `no capability ${m.id}` }
      const args = JSON.parse(m.args)
      const tool = toolNameOf(cap)
      const touches = cap.risk !== 'read'
      const set = cap.override?.() || policyOf(tool)
      if (readOnly && touches) return { error: `read-only run: ${cap.id} was not done` }
      // a plan does not even list what only the person may decide
      if (mode === 'plan' && personOnly(cap.id, args))
        return { error: `${cap.id} is changed only by the person, not by a program` }
      const planned = planCall(cap, args, tool, touches)
      if (planned) return planned
      let preapproved = false
      if (mode === 'real' && touches) {
        const allowed = await approval(cap, args, tool, set)
        if (typeof allowed === 'string') return { error: allowed }
        preapproved = allowed
      }
      return [cap, args, touches, set, preapproved]
    }
    const invokeCall = async (cap, args, touches, set, preapproved) => {
      const r = await reg.call(cap.id, args, {
        source,
        reason: `script:${mode}${why ? ` ${why}` : ''}`,
        signal,
        override: set,
        preapproved,
        api,
        context,
        authority: authority && { ...authority, preapproved },
      })
      if (cap.untrusted) untrusted = true
      onEvent?.({ id: cap.id, args, ok: r.ok, change: touches, mode })
      if (mode === 'real' && touches) changes.push({ id: cap.id, args, ok: r.ok, ...(r.ok ? {} : { error: r.error }) })
      const v = unwrap(r.value)
      return r.ok || v?.exitCode != null ? { value: JSON.stringify(v) } : { error: failureText(r) }
    }
    const capabilityReply = async (m) => {
      const call = await prepareCall(m)
      if (!Array.isArray(call)) return call
      return invokeCall(...call)
    }
    const limit = timeoutMs ?? (mode === 'plan' ? LIMITS.planMs : LIMITS.realMs)
    const deadline = Date.now() + limit
    let calls = 0
    let settled = false
    const finish = (r) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener?.('abort', cancel)
      worker.terminate()
      resolve({ ...r, effects, changes, calls, nested, untrusted })
    }
    const timer = setTimeout(
      () => finish({ ok: false, error: `the script ran longer than ${Math.round(limit / 1000)} s and was stopped` }),
      limit,
    )
    const cancel = () => finish({ ok: false, error: 'stopped' })
    signal?.addEventListener?.('abort', cancel, { once: true })
    worker.on('error', (e) => finish({ ok: false, error: `sandbox failed: ${e?.message ?? String(e)}` }))
    // another routine's script, run inside this one: planned with it (its changes join this plan and need the same approval) or run
    // with it (bound to the same approved list). Depth is limited and a routine cannot call itself, directly or through another.
    const callRoutine = async ({ name, input: given }, reply) => {
      const callee = routineLookup?.(name)
      const error = !callee
        ? `no routine "${name}"`
        : !callee.script
          ? `routine "${callee.id}" has no script`
          : chain.includes(callee.id)
            ? `routine "${callee.id}" would call itself`
            : mode === 'real' && routineHashes && routineHashes[callee.id] !== hashScript(callee.script)
              ? `routine "${callee.id}" changed or was not in the approved plan`
              : ''
      if (error) return reply({ error })
      nested.push({ id: callee.id, title: callee.id, hash: hashScript(callee.script) })
      const done = mode === 'real' ? reg.onRoutine?.({ id: callee.id }) : undefined // a chat of its own, under this one
      const sub = await runScript({
        code: callee.script,
        reg,
        mode,
        approved,
        ask,
        api,
        context,
        signal,
        source,
        why: callee.id,
        alsoAllow,
        onEvent,
        input: given,
        depth: depth + 1,
        chain: [...chain, callee.id],
        routineHashes,
        timeoutMs: Math.max(1000, deadline - Date.now()),
        tools,
        readOnly,
        authority,
      })
      done?.(sub)
      for (const e of sub.effects) effects.push({ ...e, via: callee.id })
      for (const c of sub.changes) changes.push({ ...c, via: callee.id })
      nested.push(...sub.nested)
      if (sub.untrusted) untrusted = true
      calls += sub.calls
      return reply(
        sub.ok
          ? { value: sub.value === undefined ? undefined : JSON.stringify(sub.value) }
          : { error: `the routine "${callee.id}" failed: ${sub.error}` },
      )
    }
    worker.on('message', async (m) => {
      if (m.type === 'done') return finishScriptMessage(m, finish)
      if (m.type !== 'call' || settled) return
      const reply = (r) => !settled && worker.postMessage({ type: 'reply', n: m.n, ...r })
      try {
        if (++calls > LIMITS.calls) return reply({ error: `more than ${LIMITS.calls} calls in one script` })
        if (m.id === ROUTINE_CALL) return await callRoutine(JSON.parse(m.args), reply)
        return reply(await capabilityReply(m))
      } catch (e) {
        reply({ error: String(e?.message ?? e) })
      }
    })
    if (signal?.aborted) return finish({ ok: false, error: 'stopped' })
    worker.postMessage({
      type: 'run',
      code,
      ids,
      help: JSON.stringify(help),
      input: input === undefined ? undefined : JSON.stringify(input),
      syncMs: LIMITS.syncMs,
    })
  })
}

// a failed tool call says why in its own output; the kernel's own refusal says why in `error`
const failureText = (r) => {
  const body = unwrap(r.value)
  return typeof body === 'string' && body ? body : body?.error ? String(body.error) : r.error || 'the call failed'
}

// a capability run by a governed tool returns { output: [{ type: 'text', text }] }: the script wants the value
function unwrap(v) {
  if (v && typeof v === 'object' && Array.isArray(v.output)) {
    const text = v.output.map((o) => o?.text ?? '').join('\n')
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }
  return v
}

export const planScript = (opts) => runScript({ ...opts, mode: 'plan' })
