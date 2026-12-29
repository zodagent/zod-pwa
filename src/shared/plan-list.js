// The plan checklist of a reply: the steps Zod is going to take, each todo, doing, done, skipped or failed, so the person can see what is happening and the agent has a list to stick to.
// Two things write it: the agent itself (the plan_update tool) and the harness when it splits a job into parts (planner.js). One shape: { steps: [{ text, state }] }.
// Pure (no drawing, no network), shared by the hub that keeps it and the window that draws it.

export const PLAN_LIMITS = { steps: 12, text: 90 }

const clip = (s, n = PLAN_LIMITS.text) => {
  const t = String(s ?? '')
    .replace(/^\s*(\d+[.)]|[-*•])\s+/, '') // "1. Map the repo" is the step "Map the repo"
    .replace(/\s+/g, ' ')
    .trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

const OPEN = new Set(['todo', 'doing'])
/** Whether the plan still has work in it (a step to do or being done). */
export const isActive = (plan) => !!plan?.steps?.some((s) => OPEN.has(s.state))

/** { done: steps finished one way or another, of: all steps, now: the number (from 1) of the step being worked on or 0, text: its words, failed: how many failed } */
export function counts(plan) {
  const steps = plan?.steps || [],
    i = steps.findIndex((s) => s.state === 'doing')
  return {
    done: steps.filter((s) => !OPEN.has(s.state)).length,
    of: steps.length,
    now: i + 1,
    text: i >= 0 ? steps[i].text : '',
    failed: steps.filter((s) => s.state === 'failed').length,
  }
}

/** The header: "Plan  2 of 5". */
export const headerOf = (plan) => {
  const c = counts(plan)
  return `Plan  ${c.done} of ${c.of}`
}

/** The one line a folded card says: "Step 2 of 5 · Launch parallel audit subagents" while it works, "Plan done 5 of 5" after (with how many failed). */
export function foldedLine(plan) {
  const c = counts(plan)
  if (isActive(plan)) return c.now ? `Step ${c.now} of ${c.of} · ${c.text}` : `${c.done} of ${c.of} done`
  return c.failed
    ? `Plan finished ${c.done - c.failed} of ${c.of} · ${c.failed} failed`
    : `Plan done ${c.done} of ${c.of}`
}

/** Which steps to show when there are more than fit: a window around the one being worked on, and how many are cut above and below. */
export function windowRows(steps, cap = 7) {
  if (steps.length <= cap) return { rows: steps.map((s, i) => ({ ...s, n: i + 1 })), before: 0, after: 0 }
  const at = Math.max(
      0,
      steps.findIndex((s) => s.state === 'doing'),
    ),
    from = Math.max(0, Math.min(steps.length - cap, at - 2))
  return {
    rows: steps.slice(from, from + cap).map((s, i) => ({ ...s, n: from + i + 1 })),
    before: from,
    after: steps.length - from - cap,
  }
}

/** The plan as the decision model sees it, one short line: "1 done: Map the repo · doing: Launch parallel audit · to do: Verify; Synthesize". '' when there is none. */
export function planNote(plan) {
  const s = plan?.steps || []
  if (!s.length) return ''
  const of = (k) => s.filter((x) => x.state === k).map((x) => x.text)
  const part = (label, k) => (of(k).length ? `${label}: ${of(k).join('; ')}` : '')
  return [
    part('done', 'done'),
    part('doing', 'doing'),
    part('to do', 'todo'),
    part('skipped', 'skipped'),
    part('failed', 'failed'),
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The plan of the parts the harness split a job into (planner.js nodes: pending | running | done | failed | skipped). */
export function fromNodes(nodes) {
  const state = { pending: 'todo', running: 'doing', done: 'done', failed: 'failed', skipped: 'skipped' }
  return {
    steps: nodes.slice(0, PLAN_LIMITS.steps).map((n) => ({ text: clip(n.task), state: state[n.state] || 'todo' })),
  }
}

/** The steps the agent wrote: a list of strings, or one text with a step on each line. */
const stepsOf = (v) =>
  (Array.isArray(v) ? v : String(v || '').split(/\n|;/))
    .map((x) => clip(typeof x === 'string' ? x : x?.text))
    .filter(Boolean)

/** One step doing: the first of the to-do ones, unless one already is. */
const advance = (steps) => {
  if (steps.some((s) => s.state === 'doing')) return
  const next = steps.find((s) => s.state === 'todo')
  if (next) next.state = 'doing'
}

/** Each op changes `steps` and answers '' or why it could not. */
const OPS = {
  set: (steps, a) => {
    const list = stepsOf(a.steps).slice(0, PLAN_LIMITS.steps)
    if (!list.length) return 'set needs steps: a list of short sentences, one per step'
    steps.length = 0
    for (const text of list) steps.push({ text, state: 'todo' })
    return ''
  },
  add: (steps, a) => {
    const text = clip(a.text ?? a.step)
    if (!text) return 'add needs the text of the new step'
    if (steps.length >= PLAN_LIMITS.steps)
      return `a plan has at most ${PLAN_LIMITS.steps} steps: finish or skip some first`
    steps.push({ text, state: 'todo' })
    return ''
  },
  done: (steps, _a, pick) => mark(steps, pick, 'done', 'done'),
  skip: (steps, _a, pick) => mark(steps, pick, 'skipped', 'skip'),
}
function mark(steps, pick, state, op) {
  if (pick < 0) return `${op} needs the number of a step (from 1 to ${steps.length || 0})`
  steps[pick].state = state
  return ''
}

/**
 * What a plan_update call does to the plan: { ok, list, said }. Ops: set (steps: the whole list, the first becomes doing), done (step: its number from 1; the next one
 * becomes doing), add (text), skip (step). There is never more than one step doing, and the list never has more than PLAN_LIMITS.steps steps.
 */
export function reduce(plan, a = {}) {
  const steps = (plan?.steps || []).map((s) => ({ ...s })),
    op = String(a.op || ''),
    at = Math.floor(Number(a.step ?? a.index)),
    pick = at >= 1 && at <= steps.length ? at - 1 : -1,
    bad = (said) => ({ ok: false, list: plan, said })
  if (!Object.hasOwn(OPS, op)) return bad('op is set, done, add or skip')
  const why = OPS[op](steps, a, pick)
  if (why) return bad(why)
  advance(steps)
  const list = { steps },
    c = counts(list)
  return {
    ok: true,
    list,
    said: isActive(list)
      ? `${c.done} of ${c.of} done; now: step ${c.now}, ${c.text}`
      : `all ${c.of} steps are finished`,
  }
}

/** The plan_update tool: reads and writes the plan of the run in `ctx.st`, and tells the window (`ctx.plan`). Answers [ok, words]. */
export function planTool(a, ctx) {
  const st = ctx?.st
  if (!st) return [false, 'there is no run to keep a plan for']
  const r = reduce(st.planList, a)
  if (!r.ok) return [false, r.said]
  st.planList = r.list
  ctx.plan?.(r.list)
  return [true, r.said]
}

/** Tells the window the plan the harness made from its parts, and keeps it on the run so the reply saves it. */
export function publishNodes(emit, st, nodes) {
  const plan = fromNodes(nodes)
  st.planList = plan
  emit(st.runId, { kind: 'plan', runId: st.runId, mid: st.mid, plan })
}
