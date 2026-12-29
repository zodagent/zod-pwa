// The policy host. Every judgement point asks decide(kind, state) and gets an answer; what stands behind the answer can change without touching the caller. Today the answer
// comes from the hand-written rule for that kind (RULES). The learned network is a SHADOW: it is run on the same state and its answer is written down beside what
// really happened. Only when the person turns on "Let the model run the agent" (setting modelInCharge) does it act, and then only to end a run (see cycle). Promoting a kind to the learned policy would be a decision for the scoreboard (research/), not a switch in this file.
//
// KINDS is the manifest: what each judgement point reads and what it may answer. A new judgement point is a new entry here and a rule, not a new code path in the caller.

import { createBlindTap } from '../micro/blind/adapter.js'
import { createReuse, decodeReuse, REUSE_ANSWERS, REUSE_SLOTS } from '../micro/reuse-infer.js'
import { REUSE_PACK } from '../micro/reuse-pack.js'
import { createShadowTap } from '../micro/strategy/shadow.js'
import { createRunner, decodeWeights, STEP_ACTIONS } from '../micro/unified-infer.js'
import { UNIFIED_PACK } from '../micro/unified-pack.js'
import { fromOutside } from './decide.js'
import { callsOfMessages, createHabits, habitRow, sequenceOf } from './habits.js'
import { nextReplay, renderOf } from './levers.js'
import { finish, ledgerOf, runKey, turn } from './outcomes.js'
import {
  MAPPING_VERSION,
  noteExtras,
  REUSE_MAPPING_VERSION,
  reuseState,
  STEP_SLOTS,
  stepState,
} from './policy-state.js'
import { recordFields } from './records.js'
import { createStateStore } from './state-store.js'
import { steerOf } from './steer.js'
import { cycleRow } from './traces.js'

const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))
const SAME_PLAN = 0.8 // a saved plan is reused only on a clear yes from the decision model
const STUCK_AT = 4 // the same step this many times in a row ends the loop with an answer
const TAKE_OVER_MARGIN = 0.25 // in charge: the network ends a run only when its choice leads the next one by this much (not tuned on real runs: see research/)
const ENDS = new Set(['finish', 'stop']) // step answers the harness can act on today: end the run (an answer now) or defer (consult the chat model for this step); the rest have no control to attach to and are only noted

export const KINDS = {
  stuck: { slots: ['sameInARow'], answers: ['go on', 'answer now'] },
  planReuse: { slots: ['sameJob'], answers: ['plan afresh', 'reuse the saved plan'] },
  step: { slots: STEP_SLOTS, answers: STEP_ACTIONS },
  // shadow only, and no rule in charge: a note says what the small network would answer (reuse the earlier result of this tool, run it again, or ask the decision model) before the chat model drafts the call. Nothing acts on it.
  reuse: { slots: REUSE_SLOTS, answers: REUSE_ANSWERS },
}

/** The rule that is in charge for each kind: what the code did before the host existed. */
const RULES = {
  stuck: (s) => (s.same >= STUCK_AT ? 1 : 0),
  planReuse: (s) => (s.p >= SAME_PLAN ? 1 : 0),
}

/** The shadow: a number that says which weights it was (so a note can be replayed against the same ones). */
const VERSION = Number.parseInt(UNIFIED_PACK.v.slice(0, 8), 16)
const REUSE_VERSION = Number.parseInt(REUSE_PACK.v.slice(0, 8), 16)

/** The action a runner chose: the shipped network gives an index into the eight; a lab's player may name its own (replay, render). */
const actOf = (r) => r.act ?? STEP_ACTIONS[r.best]

/** In charge: a call the network would end becomes an answer now (the exit the stuck rule uses); one it is unsure of goes to the chat model. Permissions, the gate and the budget are not touched. */
function takeOver(d, r, mayEnd, steer = null) {
  // with steering on (modelRunsSteps) System 3 may also look at an ANSWER the decision model chose: have it checked by the chat model (defer) or retry the failed step first; a premature answer is
  // the commonest slip. It never turns an answer into a different answer, and never touches "ask the person" or a plan.
  const onAnswer = !!steer && d.op === 'answer'
  if ((d.op !== 'call' && !onAnswer) || r.margin < TAKE_OVER_MARGIN) return null
  const act = actOf(r)
  if (!onAnswer && mayEnd && ENDS.has(act))
    return {
      ctl: 1,
      out: { op: 'answer', why: `the model ended the run (${act})`, brief: 'Say what was done and what is left.' },
    }
  if (act === 'defer')
    return { ctl: 2, out: { op: 'defer', why: 'the model was not sure of this step', candidates: [] } }
  return steer ? steer(act) : null // retry, wait, switch, escalate: only with modelRunsSteps (steer.js checks each in code)
}

/** The row the chat shows for the local network: its choice and its margin, and whether it only watched or acted. `ms` is how long it took to answer. */
function localLine(r, took, ms) {
  const act = took
    ? (took.said ?? (took.ctl === 1 ? 'took over: ended the run' : 'took over: handed this step to the chat model'))
    : 'watching: the decision model decides'
  return `System 3: ${actOf(r)} | margin ${r.margin.toFixed(2)} | ${act} | ${ms.toFixed(1)} ms`
}

/**
 * The reuse shadow for a tool call the decision model chose: the small network's answer on what is known before drafting, written as numbers. And, for the PREVIOUS such call, whether
 * running it again really returned the same thing (the check after the fact). Never throws, never changes the run.
 */
function reuseNote(run, d, row) {
  try {
    const p = run.reusePending
    run.reusePending = null
    if (p) {
      const h = run.history.slice(p.at)
      const g = h.find((x) => x.gist.startsWith(`${p.name} `))
      const same = g?.gist.slice(p.name.length + 1).startsWith(`${p.args} -> `)
      row.rv = !g ? -1 : !same ? -1 : g.gist.endsWith(p.result) ? 1 : 0 // 1: the same call gave the same result, 0: a different one, -1: no comparable call followed
    }
    if (d.op !== 'call') return
    const f = reuseState(run.history, d)
    if (!f) return
    reuse ||= createReuse(decodeReuse(REUSE_PACK), REUSE_PACK.margin, REUSE_PACK.mask)
    const r = reuse(f)
    f.forEach((v, i) => {
      row[`u${i}`] = v
    })
    Object.assign(row, { ru: r.answer, rawu: r.raw, mu: r.margin, vu: REUSE_VERSION, mapu: REUSE_MAPPING_VERSION })
    const last = [...run.history].reverse().find((x) => x.gist.startsWith(`${d.name} `))
    const m = / -> (?:ok|failed): ([\s\S]*)$/.exec(last?.gist || '')
    run.reusePending = {
      answer: r.answer,
      f,
      name: d.name,
      at: run.history.length,
      args: last.gist.slice(d.name.length + 1, last.gist.indexOf(' -> ')),
      result: m?.[1] ?? '',
    }
  } catch (e) {
    if (process?.env?.ZOD_DEBUG) console.error(e)
  }
}
let reuse = null

/** At the first cycle of a top-level run: look up the habit for its request, to be compared with what the run does (the answer is kept on the run's ledger). */
function lookUpHabit(habits, run, step, getSettings) {
  if (habits && step === 0 && run.depth === 0 && getSettings().traces !== false)
    ledgerOf(run).habit = habits.find(run.objective).catch(() => null)
}

/** At the end of a top-level run: what the nearest habit would have predicted against what the run did, as numbers; and a run that went well becomes (or firms up) the habit for its request. Never throws. */
async function noteHabit(habits, run, traces, keepCalls = false) {
  try {
    const seq = sequenceOf(run.history.slice(run.before))
    traces.record('habit', { ...runKey(run), ...habitRow(await run.ledger?.habit, seq) })
    if (seq.length && !run.history.slice(run.before).some((h) => h.gist.includes('-> failed')))
      await habits.learn(run.objective, seq, keepCalls ? callsOfMessages(run.messages) : null)
    await traces.flush()
  } catch {}
}

/** What came of the PREVIOUS decision (outcomes.js), noted beside this cycle's note. Never throws. */
function settle(run, step, row, traces) {
  try {
    const settled = turn(run, step, row.op, row.ctl ?? 0)
    if (settled) traces.record('outcome', settled)
  } catch {} // only notes
}

/** The decision model's yes/no on "may the earlier result stand?" (probability of yes 0.5 or more); false when it cannot be asked. */
async function verdict(run, d, got) {
  try {
    const after = run.history.slice(-6).map((h) => h.gist)
    const q = {
      reuse: `Does the earlier result of ${d.name} still answer what is needed now, with nothing that could change it done since?`,
    }
    const p = await run.decider?.judge?.(
      q,
      { objective: run.objective, earlier: got.text.slice(0, 300), recent: after, call: d.args || null },
      run.st?.signal,
    )
    return Number.isFinite(p?.reuse) && p.reuse >= 0.5
  } catch {
    return false
  }
}

/** The full output of the tool's latest earlier call in this run (and the arguments it was given), from the conversation itself; null when it is not there. */
function earlierResult(messages, name) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const call = messages[i].tool_calls?.findLast?.((c) => c.function?.name === name)
    if (!call) continue
    const out = messages.slice(i + 1).find((m) => m.role === 'tool' && m.tool_call_id === call.id)
    return out && typeof out.content === 'string' ? { args: call.function.arguments || '{}', text: out.content } : null
  }
  return null
}

export function createPolicyHost({ traces, getSettings = () => ({}), blind = null, files = null }) {
  const habits = files ? createHabits({ files }) : null // shadow only: notes how repetitive the person's requests are (habits.js)
  let runner = null
  let tap = null // the strategic controller watching (setting strategistShadow, off by default): it never acts and its failures are swallowed
  /** The strategic controller's record of this cycle, beside the harness's own (numbers only). */
  const watch = (run, step, d) => {
    // a lab seam (off unless a lab sets it): observers of the cycle that only watch, e.g. the blind controller's adapter; whatever they do cannot change the run
    for (const f of globalThis.__zodCycleObservers ?? []) {
      try {
        f(run, step, d)
      } catch {}
    }
    if (getSettings().strategistShadow === true) {
      tap ||= createShadowTap()
      const shadow = tap.observe(run, step, d)
      if (shadow) traces.record('strategist', shadow)
    }
    watchBlind(run, step, d)
  }
  let blindTap = null // the blind controller's model pack, downloaded from its repository when the person switches it on (setting blindShadow): it only ever proposes, never acts
  let blindOf = null
  const watchBlind = (run, step, d) => {
    if (!blind || getSettings().blindShadow !== true) return
    try {
      const pack = blind.cached()
      if (!pack) return void blind.ensure() // not installed yet: look at what is stored, or fetch it (not more than every half hour); this cycle is not observed
      if (blindOf !== pack) {
        blindOf = pack
        blindTap = createBlindTap({ weights: pack.network.weights, shape: pack.network.shape })
      }
      const row = blindTap.observe(run, step, d)
      if (row) traces.record('blind', row)
    } catch {} // it only watches: nothing it does may change the run
  }
  const shadow = () => {
    runner ||= createRunner(decodeWeights(UNIFIED_PACK))
    return runner
  }
  /** The reply put together from the tool results instead of written (levers.js), when System 3 chose `render` and it is allowed; else the decision as it was. */
  function rendered(run, d, act, row) {
    const text = act === 'render' && getSettings().modelCanRender === true && d.op === 'answer' ? renderOf(run) : null
    if (!text) return d
    row.ctl = 7
    return { ...d, render: text, why: 'the reply is put together from the tool results' }
  }
  /** The network looks at the same state: its choice goes into the note and, when it is in charge, into the chat; the decision to use (d, or the network's takeover). Never throws. */
  function glance(run, step, d, row, charge, say, first = null) {
    try {
      const f = stepState(run, step)
      const t0 = performance.now()
      const r = (globalThis.__zodStepRunner ?? shadow()).step(f, { run, step, d, first }) // a lab seam (off unless a lab sets it): any policy in place of the shipped network, shown System 1's numbers too
      const ms = performance.now() - t0
      f.forEach((v, i) => {
        row[`s${i}`] = v
      })
      Object.assign(row, { net: r.best, netMargin: r.margin, ver: VERSION, map: MAPPING_VERSION })
      const steer = getSettings().modelRunsSteps === true ? (act) => steerOf(run, act) : null
      const t = charge ? takeOver(d, r, getSettings().modelCanEnd === true, steer) : null
      if (charge) say?.(localLine(r, t, ms), ms) // the person sees the local model at work, in its own style
      if (!t) return charge ? rendered(run, d, actOf(r), row) : d
      row.ctl = t.ctl
      return t.out
    } catch {
      return d
    }
  }
  return {
    kinds: KINDS,
    /** The answer that is in charge for this kind. Always the rule. */
    decide(kind, state) {
      const rule = RULES[kind]
      if (!rule) throw new Error(`no rule in charge of "${kind}"`)
      return rule(state)
    },
    /**
     * Notes the agent loop's cycle (what was known, what the decision model decided) and, beside it, what the network would have chosen from the same state. The network cannot
     * change the run: any failure in it is swallowed.
     */
    /**
     * ACTIVE, off by default (modelInCharge and modelCanReuse): the earlier result of a tool that only looks, when the small network judges it still answers. "Reuse" is taken as
     * said. "Ask" puts one yes/no question to the decision model (decider.judge: does the earlier result still answer, with nothing changed since?) and reuses on 0.5 or more;
     * if it cannot be asked the call is made. The kernel (a changing tool, a failed result, different arguments) is already in the answer. When it reuses, the earlier output goes
     * into the conversation as this step's result and the run goes on: resolves true. Otherwise null (the call is made as before).
     */
    async reuse(run, d, step, show) {
      const s = getSettings()
      const p = run.reusePending
      if (s.modelInCharge !== true || s.modelCanReuse !== true || d.op !== 'call' || !p || p.name !== d.name)
        return null
      if (p.answer === 1) return null
      const got = earlierResult(run.messages || [], d.name)
      if (!got) return null
      if (p.answer === 2 && !(await verdict(run, d, got))) return null
      run.reusePending = null // the call is not made: there is nothing to compare afterwards
      traces?.record('reuse', { step: run.step ?? 0, ans: p.answer, len: got.text.length })
      const { st, messages, history } = run
      show(st, `Reused the earlier result of ${d.name} (the local model judged it still current)`, true, 0, {
        local: true,
      })
      const id = `${(st.label || '').replace(/\W/g, '')}reuse_${step}`
      messages.push({
        role: 'assistant',
        content: null,
        tool_calls: [{ id, type: 'function', function: { name: d.name, arguments: got.args } }],
      })
      messages.push({ role: 'tool', tool_call_id: id, content: got.text })
      history.push({ gist: `${d.name} ${clip(got.args, 80)} -> ok: ${clip(got.text.replace(/\s+/g, ' '), 100)}` })
      run.last = { ok: true, text: clip(got.text, 300), outside: fromOutside(d.name) }
      run.outputs.push(`${d.name}: ${run.last.text}`)
      return true
    },
    cycle(run, step, first, d, say) {
      if (run.st) run.st.run = run // so a note written from inside a tool call (a gate verdict) can name its run and step
      const charge = getSettings().modelInCharge === true
      const row = traces ? cycleRow(run, step, first, d) : {}
      const out = getSettings().traces !== false || charge ? glance(run, step, d, row, charge, say, first) : d
      if (!traces) return out
      try {
        Object.assign(row, noteExtras(run))
      } catch {} // the extras are only extras: the plain note is still kept
      // for the NEXT cycle's note: what the decision model thought of 'done' just now (null when it gave no usable number)
      run.modelDone = Number.isFinite(d.pDone) ? d.pDone : null
      if (getSettings().traces !== false || getSettings().modelCanReuse === true) reuseNote(run, out, row)
      watch(run, step, d)
      try {
        // decision records v2: the state store is fed from the run's history, and its numbers go into the note (hidden from enumeration so a run can still be cloned)
        if (!run.state)
          Object.defineProperty(run, 'state', { value: createStateStore(), enumerable: false, writable: true })
        run.state.sync(run.history)
        Object.assign(row, recordFields(out, first, run.state))
      } catch {} // only extras
      traces.record('cycle', row)
      settle(run, step, row, traces)
      lookUpHabit(habits, run, step, getSettings)
      return out
    },
    /**
     * Before the decision model is asked: the next call of a habit, when System 3 chooses `replay` (a lab's player supplies it; the shipped network has no such action) and levers.js allows it.
     * It saves the decision-model request and the request that writes the arguments. Returns a decision, or null (the cycle goes on as before). Never throws.
     */
    async replay(run, step) {
      try {
        const s = getSettings()
        const runner = globalThis.__zodStepRunner
        if (!habits || !runner || s.modelInCharge !== true || s.modelCanReplay !== true || run.depth !== 0) return null
        const led = ledgerOf(run)
        led.habit ??= habits.find(run.objective).catch(() => null)
        const habit = await led.habit
        led.habitNow = habit // for the player's later inputs
        const next = nextReplay(run, habit)
        if (!next) return null
        const r = runner.step(stepState(run, step), { run, step, phase: 'pre', habit, next })
        if (actOf(r) !== 'replay' || r.margin < TAKE_OVER_MARGIN) return null
        led.replays = (led.replays ?? 0) + 1
        traces?.record('replay', { ...runKey(run), step, seen: habit.n, dist: habit.dist })
        return {
          op: 'call',
          name: next.name,
          args: next.args,
          missing: [],
          also: [],
          why: `replayed from a habit seen ${habit.n} time${habit.n === 1 ? '' : 's'}`,
        }
      } catch {
        return null
      }
    },
    /** A gate verdict (gate.js), noted as numbers beside the run's other notes; nothing is kept for a chat run with no decision loop. Never throws. */
    gated(st, row) {
      const run = st.run
      if (!traces || !run) return
      try {
        traces.record('gate', { ...runKey(run), step: run.step ?? 0, ...row })
      } catch {}
    },
    /** The loop is over: the last decision's outcome, and how the run went. Never throws, never changes the run. */
    ended(run) {
      if (!traces) return
      try {
        for (const [kind, row] of finish(run)) traces.record(kind, row)
        void traces.flush() // the run is over: keep its notes now, not when the next run writes one
        if (habits && run.depth === 0 && getSettings().traces !== false) {
          const done = noteHabit(habits, run, traces, getSettings().modelCanReplay === true)
          globalThis.__zodPending?.push(done) // a lab seam (off unless a lab sets it): lets a game wait until the habit is written before the next task begins
        }
      } catch {}
    },
  }
}
