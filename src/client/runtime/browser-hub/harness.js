// The decision harness: the loop in which a decision model chooses each step and the chat model only writes words (and the arguments a decision model cannot
// read off the request). decide.js holds the questions and the judgments; the gate (approvals) and the tools stay with the chat runner, which hands them in.

import { planNote, publishNodes } from '../../../shared/plan-list.js'
import { ARG_RULE, unsaid } from './arg-gaps.js'
import { budgetOf } from './budget.js'
import { cleaner } from './clean-text.js'
import { fromOutside } from './decide.js'
import { decisionArgs, modelsOf } from './decision-args.js'
import { conversationOf, readsOnly, withEvidence } from './harness-helpers.js'
import { planByJev } from './jev-plan.js'
import { readDependencies, recoveryOf, together, uncovered, unmet } from './parts.js'
import { boardOf, LIMITS, parsePlan, reopen, schedule } from './planner.js'
import { sameRun } from './policy-state.js'
import { steerStep } from './steer.js'
import { readTurn } from './stream.js'
import { thinking } from './thought-keep.js'

const EMERGENCY = 'emergency fallback: the decision model is not answering'
const MAX_ROUNDS = 3 // recovery rounds after a plan has run
const MAX_CONSULTS = 3 // after this many unsure steps in a run, the turn ends with an account of what was done
const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))
export const secs = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`)

/** The chat as plain text, so a provider that rejects tool calls without a tool list still takes it when words are asked for. */
export function flatten(messages) {
  return messages.map((m) => {
    if (m.role === 'tool') return { role: 'user', content: `[a tool returned]\n${m.content}` }
    if (m.tool_calls)
      return {
        role: 'assistant',
        content:
          `${m.content || ''}[called ${m.tool_calls.map((c) => `${c.function.name} ${clip(c.function.arguments, 200)}`).join('; ')}]`.trim(),
      }
    return m
  })
}

export function createHarness({ requestTurn, useTool, converse, journalOf, emit, rid, plans }) {
  /** What the decision model did, as a row in the reply (the "Decided: …" line the chat already draws). */
  function showDecision(st, text0, ok = true, ms = 0, { verb = '', at = st.text.length, local = false } = {}) {
    const text = st.label ? `[${st.label}] ${text0}` : text0
    const id = rid('d')
    const run = {
      id,
      name: 'decision',
      status: 'running',
      doing: text,
      args: decisionArgs(st, text, verb, local),
      startedAt: Date.now(),
      at,
    }
    st.start()
    emit(st.runId, { kind: 'tool_start', runId: st.runId, mid: st.mid, run })
    const patch = { status: ok ? 'success' : 'error', result: clip(text, 400), durationMs: ms }
    emit(st.runId, { kind: 'tool_end', runId: st.runId, mid: st.mid, rid: id, patch })
    st.toolRuns.push({ id, name: 'decision', status: patch.status, args: run.args, result: patch.result, at: run.at })
  }

  /** The chat model writes words: the reply streams into the bubble (`brief` says what the decision model wants said). A sub-task is quiet: its words are returned, not shown. */
  async function speak(st, provider, messages, brief) {
    const ask = flatten(brief ? [...messages, { role: 'system', content: brief }] : messages)
    const { res } = await requestTurn(
      st,
      provider,
      ask,
      [],
      null,
      st.quiet ? 'Writing a sub-task result' : 'Writing the reply',
    )
    const { show, said, clean } = printer(st)
    await readTurn(res, {
      onText: (t) => show(clean.push(t)),
      onThink: (t) => !st.quiet && thinking(st, emit, t),
    })
    show(clean.flush())
    if (!said().trim() && clean.cut) show('I could not put that into words: please ask again.')
    return said()
  }

  /** Where the chat model's words go: into the reply (not for a quiet part), cleaned of tool-call tags. */
  function printer(st) {
    let first = true
    let said = ''
    const show = (t) => {
      if (!t) return
      said += t
      if (st.quiet) return
      st.start()
      const out = first && st.text && !/\s$/.test(st.text) ? `\n\n${t}` : t
      first = false
      st.text += out
      emit(st.runId, { kind: 'token', runId: st.runId, mid: st.mid, text: out })
    }
    return { show, said: () => said, clean: cleaner() }
  }

  /** One request to the chat model: its tool calls and its words (shown in the reply unless `silent`). */
  async function askChat(st, provider, messages, offer, { forced = null, label, silent = false }) {
    const { res } = await requestTurn(st, provider, messages, offer, forced, label)
    const { show, said, clean } = printer(st)
    const turn = await readTurn(res, { onText: (t) => silent || show(clean.push(t)), onThink: () => {} })
    if (!silent) show(clean.flush())
    return { calls: turn.calls, said: said() }
  }

  /** A row for what the chat model was asked for: the decision model decides when it is, and this is where it shows. */
  const consulted = (st, text, d = {}) =>
    showDecision(st, [text, d.why, d.scores, d.ms && secs(d.ms)].filter(Boolean).join(' · '), true, d.ms || 0, {
      verb: 'Consulted',
    })

  /**
   * The decision model is not sure after its second look: it consults the chat model for ONE step among its best candidates. A tool call it returns is run
   * through the gate like any other and the loop goes on with the decision model; words it returns end the turn. The chat model never owns the loop.
   */
  async function consultStep(run, d) {
    const { st, provider, messages, tools } = run
    run.consults = (run.consults || 0) + 1
    consulted(st, 'Not sure, so consulting the chat model for one step', d)
    const names = d.candidates || []
    const offer = names.length > 1 ? tools.filter((t) => names.includes(t.function.name)) : tools
    const { calls, said } = await askChat(st, provider, messages, offer, {
      label: 'Consulting the chat model for one step',
    })
    const picked = calls
      .filter((c) => offer.some((t) => t.function.name === c.name))
      .map((c, i) => ({
        id: `${(st.label || '').replace(/\W/g, '')}consult_${run.consults}_${i}`,
        name: c.name,
        args: c.args || '{}',
      }))
    if (!picked.length) return { end: true, value: said }
    return took(run, picked)
  }

  /** Runs the calls of a step and keeps what they returned for the part's result. */
  async function took(run, calls) {
    run.recalled ||= calls.some((c) => c.name === 'memory_recall')
    run.last = await runCalls(run.st, run.messages, calls, run.history)
    run.outputs.push(`${calls.map((c) => c.name).join(', ')}: ${run.last.text}`)
    return {}
  }

  /**
   * An unsure decision gets one more look from the decision model, with only its own best candidates on offer (a choice among three is easier than among
   * twenty-four). If it is sure then, that decision stands; if not, it consults the chat model for one step (consultStep).
   */
  async function lookAgain(st, decider, state, tools, d) {
    const names = d.candidates || []
    if (d.op !== 'defer' || names.length < 2) return d
    showDecision(st, `Not sure (${d.why}): looking again at ${names.join(', ')}`, true, d.ms)
    const again = await decideStep(
      st,
      decider,
      state,
      tools.filter((t) => names.includes(t.function.name)),
    )
    return again && again.op !== 'defer' ? again : d
  }

  /** The arguments of a tool the decision model chose that it could not read off the request, written by the chat model (made to call exactly that tool); null when it cannot. */
  async function writeArgs(st, provider, messages, tool, known = {}, missing = []) {
    try {
      const name = tool.function.name
      const set = Object.keys(known).length
        ? `These arguments are already set, keep them: ${JSON.stringify(known)}.${missing.length ? ` Give the missing ones: ${missing.join(', ')}.` : ''} `
        : ''
      const ask = [...messages, { role: 'system', content: set + ARG_RULE }]
      const { calls } = await askChat(st, provider, ask, [tool], {
        forced: { type: 'function', function: { name } },
        label: `Writing the arguments of ${name}`,
        silent: true,
      })
      const args = JSON.parse(calls.find((c) => c.name === name)?.args || '{}') || {}
      return unsaid(args, name).length ? null : args // something the person never gave: not a call, a question
    } catch (e) {
      if (st.signal.aborted) throw e
      return null
    }
  }

  /** One cycle's tool calls, side by side (the looking ones need no approval). Returns the last result. */
  async function runCalls(st, messages, calls, history) {
    messages.push({
      role: 'assistant',
      content: null,
      tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args } })),
    })
    const outs = await Promise.all(calls.map((c) => useTool(st, c)))
    let last = null
    calls.forEach((c, i) => {
      messages.push({ role: 'tool', tool_call_id: c.id, content: outs[i] })
      const ok = !outs[i].startsWith('Error: ')
      history.push({
        gist: `${c.name} ${clip(c.args, 80)} -> ${ok ? 'ok' : 'failed'}: ${clip(outs[i].replace(/\s+/g, ' '), 100)}`,
      })
      last = { ok, text: clip(outs[i], 300), outside: ok && fromOutside(c.name) } // a failure is the tool's own words (often which of its tools to use instead), not a page's: only content that was read counts as outside
    })
    if (st.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
    return last
  }

  /** The decision model's choice for this cycle; null (and why, to the person) when it gave none. The same step four times in a row is reported, not run again. */
  async function decideStep(st, decider, state, tools) {
    let d = null
    const t0 = Date.now()
    let failure = ''
    for (let attempt = 0; attempt < 2 && !d; attempt++) {
      // one more try before the emergency path: a passing failure of the decision model should not cost it the loop
      try {
        d = await decider.decide({ ...state, screen: st.screen }, tools, st.signal, readsOnly(tools))
        st.times?.push({ kind: 'decision', ms: Date.now() - t0 })
        failure = d ? '' : 'no usable answer'
      } catch (e) {
        if (st.signal.aborted) throw e
        failure = clip(String(e?.message || e), 120)
      }
    }
    if (!d) {
      // not a consultation (the decision model asked for nothing): the emergency path, said as such. The chat model then runs the plain tool loop; every
      // call in it still passes the gate, the approvals and the budget.
      showDecision(
        st,
        `The decision model could not decide (${failure}): emergency fallback, the chat model decides this turn`,
        false,
        0,
        {
          verb: 'Emergency',
        },
      )
      return null
    }
    d.ms = Date.now() - t0
    const repeated = plans.policy.decide('stuck', { same: sameRun(state.history) }) === 1
    if (repeated && d.op === 'call')
      return {
        op: 'answer',
        why: 'the same step four times',
        brief: 'The same step succeeded several times. Say what it returned and what is left.',
      }
    return d
  }

  /** Free-text arguments drafted without the chat model: a note from the findings, instructions from the task itself. Null when something else is missing. */
  function draftArgs(st, messages, d) {
    const task = st.task || String([...messages].reverse().find((m) => m.role === 'user')?.content || '')
    const from = { note: st.board || task, body: task, content: task, text: task, description: task }
    const missing = d.missing || []
    if (!d.args || !missing.length || missing.some((k) => !from[k])) return null
    showDecision(
      st,
      `Drafted ${missing.join(', ')} for ${d.name} from the results: the chat model is not answering`,
      false,
      0,
      { verb: 'Drafted' },
    )
    return { ...Object.fromEntries(missing.map((k) => [k, clip(from[k], 800)])), ...d.args }
  }

  /** The calls of one decision: its tool with arguments (the decision model's or the chat model's) and the looks beside it. A string means the arguments could not be formed: what to say. */
  async function callsOf(st, provider, messages, tools, d, step) {
    const tool = tools.find((t) => t.function.name === d.name)
    // the decision model read what it could; the chat model is asked only for what is left (or for everything when the decision model could not be asked)
    let args = d.args
    if (!args || d.missing?.length) {
      consulted(
        st,
        `Consulting the chat model for the arguments of ${d.name}${d.missing?.length ? `: ${d.missing.join(', ')}` : ''}`,
      )
      const written = await writeArgs(st, provider, messages, tool, d.args || {}, d.missing || [])
      args = written && { ...written, ...(d.args || {}) }
    }
    if (!args) args = draftArgs(st, messages, d) // the chat model is not answering: a note or an instruction can be drafted from what the other parts found
    if (!args)
      return `You could not form the arguments for ${d.name}. Say what you need to know, and ask the person for it.`
    return [{ name: d.name, args }, ...(d.also || []).map((name) => ({ name, args: {} }))].map((c, i) => ({
      id: `${(st.label || '').replace(/\W/g, '')}call_${step}_${i}`,
      name: c.name,
      args: JSON.stringify(c.args),
    }))
  }

  const choiceText = (d) =>
    d.op === 'call'
      ? `Chose ${d.name}`
      : { ask: 'Chose to ask you', plan: 'Chose to split the job into parts' }[d.op] || 'Chose to answer'

  /**
   * Each cycle the decision model chooses the step (a tool, an answer, ask the person) and judges done / stuck / needs the person (decide.js). Without a
   * usable decision the run goes on as a plain tool-calling conversation, and the person is told so.
   */
  /** The run reached its budget: say what was done and what is left, and that the person can tell it to go on. */
  function stopAt(st, provider, messages, steps, out) {
    showDecision(st, `Stopped at the limit of ${out}: say "go on" to continue`, false)
    const brief = `You stopped at the limit of ${out}. Say what was done and what is left, and that the person can tell you to go on.`
    return speak(st, provider, messages, withEvidence(brief, steps))
  }
  const showChoice = (st, d) =>
    showDecision(
      st,
      [`${choiceText(d)}${d.why ? `: ${d.why}` : ''}`, d.scores, secs(d.ms)].filter(Boolean).join(' · '),
      true,
      d.ms,
    )

  /** A decision that is not a tool call ends the loop with the words written. (A plain reply has no brief: the person is answered as asked.) */
  function endWith(st, provider, messages, d, steps) {
    showChoice(st, d)
    const brief = d.brief || (steps.length ? 'Answer the person now: what was done, and what is left if anything.' : '') // a plain reply needs none
    return speak(st, provider, messages, withEvidence(brief, steps))
  }

  /** The chat model, consulted once, splits a job into parts: [{ task, after }], or null when it gave no usable plan. */
  async function planOf(st, provider, objective) {
    const system = {
      role: 'system',
      content:
        'Split the job into 2 to 6 parts, each one short sentence a person could do on its own, and list "checks": every separate thing the person asked for, as short phrases (a part can cover several; none may be left out). Reply with only JSON: {"parts": [{"task": "...", "after": [0-based numbers of the parts whose result it needs]}], "checks": ["..."]}.',
    }
    try {
      const { res } = await requestTurn(
        st,
        provider,
        [system, { role: 'user', content: clip(objective, 1500) }],
        [],
        null,
        'Planning the parts',
      )
      let said = ''
      await readTurn(res, { onText: (t) => (said += t), onThink: () => {} })
      return parsePlan(said)
    } catch (e) {
      if (st.signal.aborted) throw e
      return null
    }
  }

  /** One part of a plan, run by the same decision loop with its own small context; quiet (its words come back to the parent, they are not shown). */
  async function runPart(st, provider, messages, tools, decider, ctx, nodes, node, i) {
    const sub = Object.create(st)
    Object.assign(sub, { quiet: true, label: `Part ${i + 1}` })
    const board = boardOf(nodes, node) // everything the finished parts found, not only the ones this part declared
    Object.assign(sub, { board, task: node.task })
    const ask = [
      messages[0],
      {
        role: 'user',
        content: `Part of a bigger job: "${clip(ctx.objective, 300)}"\nYour part: ${node.task}${board ? `\nWhat the other parts found so far:\n${board}` : ''}\nDo this part, then report in a few sentences.`,
      },
    ]
    try {
      const text = String(
        (await converseDecided(sub, provider, ask, tools, decider, { depth: ctx.depth + 1, budget: ctx.budget })) || '',
      )
      return { ok: !!text.trim(), text }
    } catch (e) {
      if (st.signal.aborted) throw e
      return { ok: false, text: String(e?.message || e) }
    }
  }

  /** The plan: one that worked before for the same job (the decision model says so), else one the chat model writes. { nodes, checks, saved } or null. */
  async function obtainPlan(st, provider, decider, ctx, tools) {
    const saved = ctx.depth === 0 ? await plans?.find(ctx.objective, decider, st.signal) : null
    if (!saved) {
      const mine = await planByJev(decider, ctx.objective, tools, st.signal)
      if (mine) {
        showDecision(st, `Built by the decision model from what the job needs: ${mine.nodes.length} parts`, true, 0, {
          verb: 'Plan',
        })
        return { ...mine, saved: null }
      }
      showDecision(
        st,
        'The decision model found no parts of its own: consulting the chat model to write them',
        true,
        0,
        { verb: 'Consulted' },
      )
      const fresh = await planOf(st, provider, ctx.objective)
      return fresh && { ...fresh, saved: null }
    }
    const n = saved.uses
    const said = `Same job as before: using the plan that worked (used ${n} time${n === 1 ? '' : 's'}), no new plan written`
    showDecision(st, said, true, 0, { verb: 'Plan' })
    return { nodes: saved.nodes.map((x) => ({ task: x.task, after: [...x.after] })), checks: saved.checks, saved }
  }

  /** Every part done and every thing asked for shown done: the plan is worth keeping, and a reused one counts as used. */
  async function keepPlan(ctx, nodes, checks, saved) {
    if (ctx.depth !== 0) return
    await plans?.remember(ctx.objective, nodes, checks)
    if (saved) await plans?.used(saved.id)
  }

  /**
   * Recovery after the parts have run, as rounds the decision model steers (at most MAX_ROUNDS, inside the plan limit and the run budget): a part that failed
   * for a passing reason is run again; one that needs the person is left and said so; what was asked for and is not shown done becomes a new part. A round that
   * changes nothing ends it. Returns the checks still not shown done.
   */
  async function recover(st, decider, nodes, checks, go) {
    let open = await unmet(decider, nodes, checks, st.signal)
    for (let round = 1; round <= MAX_ROUNDS && !st.signal.aborted; round++) {
      const todo = await recoveryPlan(st, decider, nodes, open)
      if (!todo.retry.length && !todo.more.length) break
      for (const n of todo.retry) reopen(nodes, n)
      for (const task of todo.more) nodes.push({ task, after: [] })
      st.planBook.nodes += todo.more.length
      const what = todo.retry.length
        ? `trying again ${todo.retry.map((n) => n.task).join(' · ')}`
        : `doing what is not shown done: ${todo.more.join(' · ')}`
      showDecision(st, `Round ${round}: ${what}`, true, 0, { verb: 'Recovery' })
      await go()
      open = await unmet(decider, nodes, checks, st.signal)
    }
    return open
  }

  /** One recovery round's choices: { retry: parts to run again, more: what is open and becomes a new part }. A part that needs the person is marked and left. */
  async function recoveryPlan(st, decider, nodes, open) {
    const { retry, ask } = await recoveryOf(decider, nodes, st.signal)
    for (const n of ask) n.result.text = `needs you: ${n.result.text}`
    if (ask.length)
      showDecision(st, `Needs you, not retried: ${ask.map((n) => n.task).join(' · ')}`, false, 0, { verb: 'Recovery' })
    const room = Math.max(0, LIMITS.nodes - st.planBook.nodes)
    return { retry, more: retry.length ? [] : open.slice(0, room) } // retried parts may settle what is open: look again before adding parts
  }

  /**
   * A decision to split the job: the chat model writes the plan, the decision model checks it (what depends on what; whether every thing asked for is covered),
   * the parts run (the independent ones together), and what was asked for is checked against the results, with one more round for what is not shown done.
   * False when there was no usable plan.
   */
  async function splitAndRun(st, provider, messages, tools, decider, ctx) {
    const plan = await obtainPlan(st, provider, decider, ctx, tools)
    if (!plan) return false
    const { nodes, checks, saved } = plan
    const room = () => Math.max(0, LIMITS.nodes - st.planBook.nodes - nodes.length)
    const missed = (await uncovered(decider, nodes, checks, st.signal)).slice(0, room())
    for (const task of missed) nodes.push({ task, after: [] }) // something asked for that no part covers becomes a part of its own
    await readDependencies(decider, nodes, st.signal)
    st.planBook.nodes += nodes.length
    const left = missed.length ? ` (${missed.length} added: the plan had left them out)` : ''
    showDecision(
      st,
      `Split into ${nodes.length} parts${left}: ${nodes.map((n, i) => `${i + 1}. ${n.task}`).join(' · ')}`,
    )
    const go = () =>
      schedule(
        nodes,
        (node) => runPart(st, provider, messages, tools, decider, ctx, nodes, node, nodes.indexOf(node)),
        {
          onChange: (ns) => publishNodes(emit, st, ns),
          apart: async (wave) => {
            const chosen = await together(decider, wave, st.signal)
            showDecision(
              st,
              `Ready: ${wave.map((n) => nodes.indexOf(n) + 1).join(', ')} · together: ${chosen.map((n) => nodes.indexOf(n) + 1).join(', ')}`,
              true,
              0,
              { verb: 'Scheduled' },
            )
            return chosen
          },
          onCycle: (n) =>
            showDecision(
              st,
              `Parts wait for each other: starting part ${nodes.indexOf(n) + 1} to break the cycle`,
              false,
            ),
        },
      )
    await go()
    const open = await recover(st, decider, nodes, checks, go)
    st.plan = { done: nodes.filter((n) => n.result?.ok).length, of: nodes.length } // for the policy host: how far the plan got, counted by the harness
    if (nodes.every((n) => n.result?.ok) && !open.length) await keepPlan(ctx, nodes, checks, saved)
    const lines = nodes.map(
      (n, i) => `part ${i + 1} "${n.task}": ${n.result.ok ? 'done' : 'not done'}: ${clip(n.result.text, 240)}`,
    )
    for (const gist of lines) ctx.history.push({ gist })
    messages.push({
      role: 'user',
      content: `[The parts of the job have finished:\n${lines.map((l) => `- ${l}`).join('\n')}]`,
    })
    return true
  }

  const fallback = (run) =>
    run.st.quiet ? '' : converse(run.st, run.provider, run.messages, run.tools, EMERGENCY, run.budget, run.step)

  /** The decision to split the job: plan it and run the parts (the loop then goes on and judges the result), or hand over when there is no usable plan. */
  async function planStep(run, d) {
    run.planned = true
    showChoice(run.st, d)
    const ctx = { objective: run.objective, history: run.history, depth: run.depth, budget: run.budget }
    await splitAndRun(run.st, run.provider, run.messages, run.tools, run.decider, ctx)
    return {} // the parts have run (or there was no usable plan): the decision model decides what is next; a plan is tried once per run
  }

  /** The decision to use a tool: its arguments, the call (past the gate) and what came back. */
  async function callStep(run, d, step) {
    const { st, provider, messages, tools } = run
    showChoice(st, d)
    const calls = await callsOf(st, provider, messages, tools, d, step)
    if (typeof calls === 'string') return { end: true, value: speak(st, provider, messages, calls) }
    return took(run, calls)
  }

  /** The end of a loop. A part of a plan whose tool results are short has them as its result (no chat-model request to restate them); anything else is written. */
  function finishPart(run, d) {
    const { st, provider, messages, history, before } = run
    if (d.render) {
      showChoice(st, d) // System 3 rendered the reply from the tool results (levers.js): no chat-model request
      printer(st).show(d.render)
      return d.render
    }
    const text = run.outputs.join('\n')
    if (st.quiet && d.op === 'answer' && run.outputs.length && text.length <= 500) {
      showChoice(st, d)
      return text
    }
    return endWith(st, provider, messages, d, history.slice(before))
  }

  /** One cycle: the budget, the decision, and what it leads to. Returns { end, value } when the loop is over, or {} to go round again. */
  async function cycle(run, step) {
    const { st, provider, messages, tools, decider, history, before } = run
    run.step = step
    const out = run.budget.over(st, step) // done, stuck and repeating end the loop; this is the limit of last resort
    if (out) return { end: true, value: stopAt(st, provider, messages, history.slice(before), out) }
    await st.compact?.(messages) // results pile up: what no longer fits is summarised before the next decision
    const canPlan = !run.planned && run.depth < LIMITS.depth && st.planBook.nodes + 2 <= LIMITS.nodes
    const state = {
      objective: run.objective,
      conversation: run.conversation,
      history,
      last: run.last,
      did: history.length > before,
      mode: run.mode,
      recalled: run.recalled,
      canPlan,
      checklist: planNote(st.planList),
    }
    const replayed = await plans.policy.replay?.(run, step) // System 3 replays a habit's next call: no decision-model request, no arguments to write (levers.js)
    if (replayed) return callStep(run, replayed, step)
    const first = await decideStep(st, decider, state, tools)
    const looked = first && (await lookAgain(st, decider, state, tools, first))
    if (!looked) return { end: true, value: fallback(run) }
    const d = plans.policy.cycle(run, step, first, looked, (t, ms) =>
      showDecision(run.st, t, true, ms, { local: true }),
    ) // the host may end the run when the model is in charge
    return dispatch(run, d, step)
  }

  /** What the decision leads to: a wait or a switch System 3 ordered, a plan, a consultation, a reuse, a call, or the end of the loop. */
  async function dispatch(run, d, step) {
    if (d.op === 'wait' || d.op === 'switch') return steerStep(run, d, showDecision) // System 3 ordered it (steer.js), when modelRunsSteps is on
    if (d.op === 'plan') return planStep(run, d)
    if (d.op === 'defer' && (run.consults || 0) < MAX_CONSULTS) return consultStep(run, d)
    if (d.op === 'call' && (await plans.policy.reuse(run, d, step, showDecision))) return {} // the small model reused the earlier result (off unless switched on)
    if (d.op !== 'call') return { end: true, value: finishPart(run, d) }
    return callStep(run, d, step)
  }

  async function converseDecided(st, provider, messages, tools, decider, opts = {}) {
    const objective = String([...messages].reverse().find((m) => m.role === 'user')?.content || '')
    const history = await journalOf(st.runId) // what earlier turns of this chat already did
    Object.assign(st, { gateState: { objective, history }, decider, models: modelsOf(provider, decider) }) // the call gate judges a change in this context
    st.planBook ||= { nodes: 0 } // every part of a plan counts against one limit
    const run = {
      st,
      provider,
      messages,
      tools,
      decider,
      objective,
      history,
      before: history.length,
      conversation: conversationOf(messages),
      mode: st.settings.yolo ? 'auto: runs without asking' : 'ask first',
      depth: opts.depth || 0,
      budget: opts.budget || budgetOf(st.settings),
      last: null,
      outputs: [],
      recalled: false,
      planned: false,
    }
    for (let step = 0; ; step++) {
      const r = await cycle(run, step)
      if (r.end) {
        plans.policy.ended?.(run) // the run's outcome notes (outcomes.js)
        return r.value
      }
    }
  }

  return { converseDecided, showDecision }
}
