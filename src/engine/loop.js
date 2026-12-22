// ── The loop: OBSERVE → DECIDE → VALIDATE → GATE → ACT → OBSERVE ───────────────────────────────────────────────────
// One function. It owns no intelligence: a policy decides, the engine validates, gates, runs and records. Everything a specialist model writes
// (an answer, a program, arguments) comes back as an observation marked untrusted; nothing a decision says can approve itself, and no
// specialist ever chooses what happens next.
import { validateDecision } from './contract.js'
import { t0 } from './policy/t0-rules.js'
import { buildStateView } from './state.js'

const textOf = (out) =>
  Array.isArray(out)
    ? out
        .filter((o) => o?.type === 'text')
        .map((o) => o.text)
        .join('\n')
    : String(out ?? '')

/** The messages a journal holds: its `message` entries in order, with a `compress` entry replacing everything up to its `upto`. */
export function messagesFromJournal(entries) {
  let out = []
  for (const e of entries) {
    if (e.kind === 'message') out.push({ seq: e.seq, message: e.message })
    else if (e.kind === 'compress')
      out = [
        { seq: e.seq, message: { role: 'user', content: `[Earlier in this chat, summarised]\n${e.summary}` } },
        ...out.filter((m) => m.seq > e.upto),
      ]
  }
  return out.map((m) => m.message)
}

const imagesOf = (out) => (out || []).filter((x) => x?.type === 'image' && x.data)

/**
 * @param {object} o
 * @param {string} o.run  the journal's name for this conversation
 * @param {object} o.journal
 * @param {{ decide: Function }} o.policy  decide({ state, messages, signal }) -> { decision, message?, usage?, text? }
 * @param {Map<string, object>} o.tools  every tool by name (offered or not: a call to a known one runs)
 * @param {object[]} [o.offer]  the schemas a model-controlled policy is shown
 * @param {Function} o.gate  (call, api, context) -> { block? } | undefined
 * @param {object} o.events  { toolStart, toolEnd, usage }
 * @param {object} [o.ops]  the specialist operations: { construct(decision, ctx), generate(decision, ctx), compress() }
 * @param {Function} [o.shortlist]  (objective, entries) -> [{ id, summary, risk }]
 * @param {() => { tokens: number, window: number }} [o.context]  how full the model's window is
 * @param {Record<string, { from: string, fromArgs?: object, param: string, numeric?: boolean, fixed?: object, candidates: (text: string) => { id: string, label: string }[] }>} [o.picks]  capabilities whose target is chosen among what another one lists
 * @param {() => string[]} [o.routines]  the names of the routines that are on
 * @param {Function} [o.validateArgs]  (tool name, args) -> '' | message
 * @param {AbortSignal} [o.signal]
 * @param {number} [o.maxCalls]
 * @param {object} [o.mode]  { attended, planMode, readOnly, yolo, source }
 * @param {string} o.objective
 * @param {object} [o.taskApi]  commit / getTask / waitForTask / abortTask / createTask
 * @param {string} o.conversationId  the id tools and the gate know this run by
 * @param {Function} [o.experience]
 */
export async function runLoop(o) {
  const { run, journal, policy, tools, gate, events, signal } = o
  const maxCalls = o.maxCalls ?? 200
  let calls = 0
  let steps = 0
  const memo = new Map(
    journal
      .read(run)
      .filter((e) => e.kind === 'memo')
      .map((e) => [e.key, e.value]),
  )
  const apiFor = (callId) => ({
    ...o.taskApi,
    conversationId: o.conversationId,
    callId,
    signal,
    // Pi's call memo: memo(key, context) reads, memo(key, value, context) writes (the approval a call carries)
    memo: async (...args) => {
      if (args.length < 3) return memo.get(args[0])
      memo.set(args[0], args[1])
      journal.append(run, { kind: 'memo', key: args[0], value: args[1] })
      return args[1]
    },
  })
  const obs = (op, fields) => journal.append(run, { kind: 'obs', op, ...fields })

  // one capability call: record it, gate it, run it, record what came of it
  async function runCall(c, tool, state) {
    const callId = c.id || `call-${Date.now().toString(36)}-${calls}`
    journal.append(run, {
      kind: 'act',
      callId,
      capability: c.capability,
      args: c.args,
      replay: tool.replay || 'unsafe',
    })
    events.toolStart?.(callId, c.capability, c.args)
    const t = Date.now()
    calls += 1
    let out
    let ok = true
    try {
      const bad = o.validateArgs?.(c.capability, c.args)
      let blocked
      if (bad) blocked = { block: `The arguments were refused: ${bad}` }
      else if (calls > maxCalls)
        blocked = { block: `This turn has used its ${maxCalls} calls. Say what is done and what is not.` }
      else
        blocked = await gate({ name: c.capability, arguments: c.args, id: callId }, apiFor(callId), {
          abortSignal: signal,
        })
      if (blocked?.block) {
        out = { output: [{ type: 'text', text: blocked.block }], isError: true }
        ok = false
        journal.append(run, { kind: 'approval', callId, blocked: true, text: blocked.block.slice(0, 300) })
      } else {
        out = await tool.execute(c.args, apiFor(callId), { abortSignal: signal })
        ok = !out?.isError
      }
    } catch (e) {
      out = { output: [{ type: 'text', text: `[error] ${String(e?.message || e)}` }], isError: true }
      ok = false
    }
    const text = textOf(out?.output)
    journal.append(run, { kind: 'result', callId, ok, text: text.slice(0, 8000) })
    events.toolEnd?.(callId, c.capability, ok, text, Date.now() - t, out?.output)
    o.experience?.({
      run,
      state: { objective: state.objective, last: state.last, pending: state.pending },
      decision: { op: 'act', capability: c.capability },
      observation: { ok, ms: Date.now() - t },
      mode: state.mode,
    })
    return { callId, text, ok, out }
  }

  async function act(d, state) {
    // a tool call as the transcript has it: what a specialist model reading this chat expects to see
    const msgCalls = d.calls.map((c, i) => ({
      ...c,
      id: c.id || `call-${Date.now().toString(36)}-${calls + i}`,
    }))
    if (!d.fromPolicyMessage)
      journal.append(run, {
        kind: 'message',
        message: {
          role: 'assistant',
          content: null,
          tool_calls: msgCalls.map((c) => ({
            id: c.id,
            type: 'function',
            function: { name: c.capability, arguments: JSON.stringify(c.args) },
          })),
        },
      })
    const results = await Promise.all(
      msgCalls.map(async (c) => {
        const tool = tools.get(c.capability)
        return runCall(c, tool, state)
      }),
    )
    for (const r of results) {
      journal.append(run, { kind: 'message', message: { role: 'tool', tool_call_id: r.callId, content: r.text } })
      const images = imagesOf(r.out?.output)
      if (images.length)
        journal.append(run, {
          kind: 'message',
          message: {
            role: 'user',
            content: [
              { type: 'text', text: '[picture returned by the tool above]' },
              ...images.map((im) => ({
                type: 'image_url',
                image_url: { url: `data:${im.mimeType || 'image/png'};base64,${im.data}` },
              })),
            ],
          },
        })
    }
  }

  // Read what the target could be (through the gate, like any call), then let the decision model choose among exactly those: an invented id is impossible.
  async function pickTarget(pk, d, state) {
    await act({ calls: [{ capability: pk.from, args: pk.fromArgs || {} }] }, state)
    const read = journal.read(run).findLast((e) => e.kind === 'result')
    // nothing to choose among is not a reason to invent a target: what was found is said, and the next decision sees it
    if (!read?.ok)
      return {
        error: `${pk.from} failed, so there is nothing to choose among: ${String(read?.text || '').slice(0, 300)}`,
      }
    const candidates = (pk.candidates(read.text) || []).slice(0, 200) // a choice takes at most 255 options
    if (candidates.length < 1) return { error: `${pk.from} listed nothing to choose among` }
    const picked = await policy.choose({
      state,
      question: `${pk.param} for ${d.for}`,
      instructions: `${pk.param} for ${d.for}, chosen from this request: "${String(state.objective).slice(0, 400)}".`,
      candidates,
      signal,
    })
    if (!picked || picked.key === undefined) return null
    return { ...(pk.fixed || {}), [pk.param]: pk.numeric ? Number(picked.key) : String(picked.key) }
  }

  // the operations that are not a capability call: each one is an observation the next decision sees
  async function operate(d, state, messages) {
    const ctx = { state, messages, signal }
    switch (d.op) {
      case 'observe': {
        const tool = tools.get(d.capability)
        if (tool?.replay !== 'safe')
          obs('observe', {
            ok: false,
            text: `${d.capability} is not a read-only capability, so it cannot be used to observe`,
          })
        else await act({ calls: [{ capability: d.capability, args: d.args || {} }] }, state)
        break
      }
      case 'construct': {
        // a target among a closed set (a tab, an element of the page): the candidates are read first and the decision model picks one of them
        const pk = o.picks?.[d.for]
        if (pk && policy.choose) {
          const picked = await pickTarget(pk, d, state)
          if (picked?.error) return obs('construct', { ok: false, for: d.for, text: picked.error })
          if (picked) return act({ calls: [{ capability: d.for, args: picked }] }, state)
        }
        // the specialist writes the call to the capability the decision model chose; the engine checks it and makes it, through the gate
        const t0 = Date.now()
        const r = await o.ops?.construct?.(d, ctx)
        journal.append(run, { kind: 'timing', op: 'construct', for: d.for, ms: Date.now() - t0 }) // where a slow run spent its time
        if (!r)
          return obs('construct', { ok: false, for: d.for, text: 'no specialist model is available to write this' })
        const bad = r.ok ? o.validateArgs?.(d.for, r.value) : r.error
        if (bad) return obs('construct', { ok: false, for: d.for, untrusted: true, text: String(bad) })
        await act({ calls: [{ capability: d.for, args: r.value }] }, state)
        break
      }
      case 'generate': {
        const t0 = Date.now()
        const r = await o.ops?.generate?.(d, ctx)
        journal.append(run, { kind: 'timing', op: 'generate', role: d.role, ms: Date.now() - t0 })
        if (!r)
          return obs('generate', { ok: false, role: d.role, text: 'no specialist model is available to write this' })
        if (r.usage) events.usage?.(r.usage)
        // the specialist's text is data: it is journaled as the chat's own words only for an answer, and the decision after it chooses what to do
        if (r.ok && d.role === 'answer')
          journal.append(run, { kind: 'message', message: { role: 'assistant', content: r.text } })
        obs('generate', { ok: r.ok, role: d.role, untrusted: true, text: r.text })
        break
      }
      case 'evaluate': {
        const last = journal.read(run).findLast((e) => e.kind === 'result' || e.kind === 'obs')
        obs('evaluate', {
          ok: !!last?.ok,
          text: last ? `${last.ok ? 'passed' : 'failed'}: ${String(last.text).slice(0, 200)}` : 'nothing to evaluate',
        })
        break
      }
      case 'learn':
        o.experience?.({ run, lesson: d.note, state: { objective: state.objective } })
        obs('learn', { ok: true, text: 'noted' })
        break
      case 'compress': {
        const did = await o.ops?.compress?.()
        obs('compress', { ok: !!did, text: did ? 'older turns summarised' : 'nothing to compress' })
        break
      }
      default:
        throw new Error(`the engine does not run "${d.op}"`)
    }
  }

  for (;;) {
    if (signal?.aborted) return { status: 'blocked', text: '', aborted: true }
    const entries = journal.read(run)
    const messages = messagesFromJournal(entries)
    const state = buildStateView({
      objective: o.objective,
      mode: o.mode,
      budget: { callsLeft: maxCalls - calls },
      entries,
      shortlist: o.shortlist?.(o.objective, entries) || [],
      routines: o.routines?.() || [],
      context: o.context?.() || {},
    })
    steps += 1
    let decided = t0(state, { aborted: signal?.aborted, entries, tools, objective: o.objective, steps })
    let message = null
    let said = ''
    let tier = 'T0'
    let decidedMs = 0
    if (!decided) {
      const tDec = Date.now()
      const r = await policy.decide({ state, messages, signal, entries })
      decidedMs = Date.now() - tDec
      decided = r.decision
      message = r.message
      said = r.text || ''
      tier = r.tier || policy.name || 'policy'
      if (r.usage && !r.quiet) events.usage?.(r.usage)
    }
    const v = validateDecision(decided, { capabilities: new Set(tools.keys()) })
    if (!v.ok) {
      // a refused decision is an observation the policy can correct (a model-written message keeps its calls answered)
      if (message?.tool_calls) {
        journal.append(run, { kind: 'message', message })
        for (const tc of message.tool_calls)
          journal.append(run, {
            kind: 'message',
            message: { role: 'tool', tool_call_id: tc.id, content: `error: ${v.error}` },
          })
        continue
      }
      obs('decision', { ok: false, text: `the decision was refused: ${v.error}` })
      if (++steps > 40) return { status: 'blocked', text: `The decision was refused: ${v.error}` }
      continue
    }
    const d = v.decision
    if (message) journal.append(run, { kind: 'message', message })
    journal.append(run, {
      kind: 'decide',
      tier,
      decision: {
        op: d.op,
        why: d.why,
        confidence: d.confidence,
        calls: d.calls?.map((c) => c.capability),
        for: d.for,
        role: d.role,
      },
    })
    events.decision?.({
      id: `decide-${steps}`,
      tier,
      op: d.op,
      why: d.why,
      confidence: d.confidence,
      calls: d.calls?.map((c) => c.capability),
      for: d.for,
      role: d.role,
      ms: decidedMs,
    })

    if (d.op === 'finish') {
      const spoken =
        d.say ||
        said ||
        journal.read(run).findLast((e) => e.kind === 'obs' && e.op === 'generate' && e.role === 'answer' && e.ok)
          ?.text ||
        ''
      return end(run, journal, { status: d.status, text: spoken, calls, ui: d.ui })
    }
    if (d.op === 'ask') return end(run, journal, { status: 'needs_person', text: d.text, calls, ui: d.ui })
    if (d.op === 'act') await act({ ...d, fromPolicyMessage: !!message }, state)
    else await operate(d, state, messages)
    // an answer a specialist wrote is the reply: saying it ends the turn (a summary or any other words is not)
    if (d.op === 'generate' && d.role === 'answer' && journal.read(run).at(-1)?.ok)
      return end(run, journal, { status: 'done', text: journal.read(run).at(-1).text, calls })
    if (steps > 200)
      return end(run, journal, {
        status: 'blocked',
        text: 'This turn took too many steps. Say what is done and what is not.',
        calls,
      })
  }
}

function end(run, journal, final) {
  journal.append(run, { kind: 'final', status: final.status })
  return final
}
