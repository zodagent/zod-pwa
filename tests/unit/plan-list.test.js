import { expect, test } from 'bun:test'
import { schedule } from '../../src/client/runtime/browser-hub/planner.js'
import { applyEvent } from '../../src/client/three/zodLive.js'
import { fromMarkdown, toMarkdown } from '../../src/shared/chat-markdown.js'
import {
  counts,
  foldedLine,
  fromNodes,
  headerOf,
  isActive,
  planNote,
  planTool,
  publishNodes,
  reduce,
  windowRows,
} from '../../src/shared/plan-list.js'

const states = (l) => l.steps.map((s) => s.state)
const set = (steps) => reduce(null, { op: 'set', steps }).list

test('set: the first step is the one in progress, numbering is stripped, and the list is capped', () => {
  const r = reduce(null, { op: 'set', steps: ['1. Map the repo', '- Launch the audit', 'Verify', 'Write the report'] })
  expect(r.ok).toBe(true)
  expect(r.list.steps.map((s) => s.text)).toEqual(['Map the repo', 'Launch the audit', 'Verify', 'Write the report'])
  expect(states(r.list)).toEqual(['doing', 'todo', 'todo', 'todo'])
  expect(reduce(null, { op: 'set', steps: 'One\nTwo;Three' }).list.steps).toHaveLength(3) // a text with a step on each line
  const many = reduce(null, { op: 'set', steps: Array.from({ length: 30 }, (_, i) => `step ${i}`) }).list
  expect(many.steps).toHaveLength(12)
  expect(reduce(null, { op: 'set', steps: ['x'.repeat(300)] }).list.steps[0].text.length).toBeLessThanOrEqual(90)
  expect(reduce(null, { op: 'set', steps: [] }).ok).toBe(false)
})

test('done and skip move on to the next step; there is never more than one in progress', () => {
  let l = set(['a', 'b', 'c'])
  l = reduce(l, { op: 'done', step: 1 }).list
  expect(states(l)).toEqual(['done', 'doing', 'todo'])
  l = reduce(l, { op: 'skip', step: 2 }).list
  expect(states(l)).toEqual(['done', 'skipped', 'doing'])
  expect(reduce(l, { op: 'done', step: 3 }).said).toBe('all 3 steps are finished')
  expect(isActive(reduce(l, { op: 'done', step: 3 }).list)).toBe(false)
  // marking a step that is not the one in progress changes only that step
  const m = reduce(set(['a', 'b', 'c']), { op: 'done', step: 3 }).list
  expect(states(m)).toEqual(['doing', 'todo', 'done'])
  for (const op of ['set', 'add', 'done', 'skip']) {
    const out = reduce(set(['a', 'b']), { op, steps: ['x', 'y'], text: 'z', step: 1 }).list
    expect(out.steps.filter((s) => s.state === 'doing').length).toBeLessThanOrEqual(1)
  }
})

test('add appends a step (and starts it when nothing is in progress); bad calls are refused with the reason', () => {
  const l = reduce(set(['a']), { op: 'add', text: 'b' }).list
  expect(states(l)).toEqual(['doing', 'todo'])
  const finished = reduce(set(['a']), { op: 'done', step: 1 }).list
  expect(states(reduce(finished, { op: 'add', text: 'late' }).list)).toEqual(['done', 'doing'])
  expect(reduce(l, { op: 'done', step: 9 }).ok).toBe(false)
  expect(reduce(l, { op: 'add' }).ok).toBe(false)
  expect(reduce(l, { op: 'fly' }).said).toContain('set, done, add or skip')
  const full = set(Array.from({ length: 12 }, (_, i) => `s${i}`))
  expect(reduce(full, { op: 'add', text: 'one more' }).said).toContain('at most 12')
})

test('counts, the header and the folded line say where the plan stands', () => {
  let l = set(['Map repo', 'Launch audit', 'Verify', 'Report'])
  l = reduce(l, { op: 'done', step: 1 }).list
  expect(counts(l)).toMatchObject({ done: 1, of: 4, now: 2, text: 'Launch audit' })
  expect(headerOf(l)).toBe('Plan  1 of 4')
  expect(foldedLine(l)).toBe('Step 2 of 4 · Launch audit')
  for (const n of [2, 3, 4]) l = reduce(l, { op: 'done', step: n }).list
  expect(foldedLine(l)).toBe('Plan done 4 of 4')
  expect(
    foldedLine({
      steps: [
        { text: 'a', state: 'done' },
        { text: 'b', state: 'failed' },
      ],
    }),
  ).toBe('Plan finished 1 of 2 · 1 failed')
})

test('a long plan shows a window around the step in progress, and says how many are cut', () => {
  let l = set(Array.from({ length: 12 }, (_, i) => `s${i + 1}`))
  for (let n = 1; n <= 8; n++) l = reduce(l, { op: 'done', step: n }).list
  const w = windowRows(l.steps, 7)
  expect(w.rows).toHaveLength(7)
  expect(w.rows.some((r) => r.state === 'doing')).toBe(true)
  expect(w.before + w.after + 7).toBe(12)
  expect(w.rows[0].n).toBe(w.before + 1)
  expect(windowRows(set(['a', 'b']).steps)).toMatchObject({ before: 0, after: 0 })
})

test('the decision model sees the plan in one short line', () => {
  const l = reduce(set(['a', 'b', 'c']), { op: 'done', step: 1 }).list
  expect(planNote(l)).toBe('done: a · doing: b · to do: c')
  expect(planNote(null)).toBe('')
})

test('the harness parts become the checklist as they start and finish', async () => {
  const nodes = [
    { task: 'read the page', after: [] },
    { task: 'summarise it', after: [0] },
    { task: 'save the note', after: [1] },
  ]
  const seen = []
  await schedule(nodes, async (n) => ({ ok: n.task !== 'save the note', text: 'x' }), {
    onChange: (ns) => seen.push(states(fromNodes(ns)).join(',')),
  })
  expect(seen[0]).toBe('todo,todo,todo')
  expect(seen).toContain('doing,todo,todo')
  expect(seen).toContain('done,doing,todo')
  expect(seen.at(-1)).toBe('done,done,failed')
  const sent = []
  const st = { runId: 'r', mid: 'm' }
  publishNodes((run, e) => sent.push([run, e]), st, nodes)
  expect(sent[0][1]).toMatchObject({
    kind: 'plan',
    runId: 'r',
    mid: 'm',
    plan: { steps: [{ text: 'read the page', state: 'done' }, { state: 'done' }, { state: 'failed' }] },
  })
  expect(st.planList).toBe(sent[0][1].plan)
})

test('the plan_update tool keeps the plan on the run and tells the window', () => {
  const told = []
  const ctx = { st: {}, plan: (p) => told.push(p) }
  expect(planTool({ op: 'set', steps: ['a', 'b'] }, ctx)).toEqual([true, '0 of 2 done; now: step 1, a'])
  expect(planTool({ op: 'done', step: 1 }, ctx)[0]).toBe(true)
  expect(told).toHaveLength(2)
  expect(ctx.st.planList.steps.map((s) => s.state)).toEqual(['done', 'doing'])
  expect(planTool({ op: 'done', step: 7 }, ctx)[0]).toBe(false)
  expect(told).toHaveLength(2) // a refused call changes nothing and says nothing
  expect(planTool({ op: 'set', steps: ['a'] }, {})[0]).toBe(false)
})

test('the window keeps the plan on the reply it belongs to, live and after a reload', () => {
  const list = []
  const live = new Map()
  applyEvent(list, live, { kind: 'msg_start', runId: 'r', msg: { mid: 'm1' } })
  const plan = set(['a', 'b'])
  expect(applyEvent(list, live, { kind: 'plan', runId: 'r', mid: 'm1', plan }).changed).toBe(true)
  expect(list[0].plan.steps).toHaveLength(2)
  expect(applyEvent(list, live, { kind: 'plan', runId: 'r', plan: {} }).changed).toBe(false) // not a plan
  // saved in the chat file and read back
  const md = toMarkdown({
    id: 'c1',
    title: 'x',
    messages: [
      { role: 'user', text: 'do it' },
      { role: 'assistant', mid: 'm1', text: 'Done.', plan: reduce(plan, { op: 'done', step: 1 }).list },
    ],
  })
  const back = fromMarkdown(md).messages.at(-1)
  expect(back.plan.steps.map((s) => `${s.text}:${s.state}`)).toEqual(['a:done', 'b:doing'])
})

test('the agent is told to plan first, tick steps off and not drop one; the decision model is shown the plan', async () => {
  const { chatPrompt, DECISION_GUIDE } = await import('../../src/client/runtime/browser-hub/prompts.js')
  const { createDecider } = await import('../../src/client/runtime/browser-hub/decide.js')
  const { riskOf } = await import('../../src/client/runtime/browser-hub/agent-tools.js')
  expect(DECISION_GUIDE).toContain('plan_update set')
  expect(DECISION_GUIDE).toContain('never drop a step silently')
  expect(chatPrompt({ harness: false, paired: true })).toContain('first call plan_update set')
  expect(riskOf('plan_update', { op: 'set' })).toBe('safe')
  const seen = []
  const d = createDecider({
    baseUrl: 'https://d.test/v1',
    model: 'd1',
    fetchImpl: async (_u, init) => {
      seen.push(JSON.parse(init.body))
      return Response.json({ answers: {} })
    },
  })
  const base = { objective: 'x', conversation: [], history: [], last: null, did: false, mode: 'ask first' }
  const tools = [{ type: 'function', function: { name: 'fs_list', description: 'list' } }]
  await d.decide({ ...base, checklist: planNote(set(['a', 'b'])) }, tools)
  await d.decide(base, tools)
  expect(JSON.parse(seen[0].state).plan).toBe('doing: a · to do: b')
  expect(JSON.parse(seen[1].state).plan).toBeUndefined()
})
