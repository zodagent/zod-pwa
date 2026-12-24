// Sub-tasks: a decision may split a job into parts (a plan), each part is run by the same decision loop, and the parts that do not depend on each other run together.
// This file holds the pure parts: reading a plan the chat model wrote, and scheduling it. The loop itself, and everything that guards it (gate, budget), stay in harness.js.
export const LIMITS = { depth: 2, nodes: 12, parts: 6, together: 3 }

/** @typedef {{ task: string, after: number[], result?: { ok: boolean, text: string } }} PlanNode */

/**
 * The chat model's JSON, as [{ task, after }] (2 to 6 parts; `after` lists the parts that must finish first), or null when it is not a usable plan.
 * @returns {PlanNode[] | null}
 */
export function parsePlan(text) {
  const raw = String(text || '')
  const from = raw.indexOf('[')
  const to = raw.lastIndexOf(']')
  if (from < 0 || to <= from) return null
  let list
  try {
    list = JSON.parse(raw.slice(from, to + 1))
  } catch {
    return null
  }
  if (!Array.isArray(list) || list.length < 2 || list.length > LIMITS.parts) return null
  const nodes = list.map((x, i) => ({
    task: String(typeof x === 'string' ? x : x?.task || '')
      .trim()
      .slice(0, 200),
    after: [...new Set((Array.isArray(x?.after) ? x.after : []).map(Number))].filter(
      (j) => Number.isInteger(j) && j >= 0 && j < list.length && j !== i,
    ),
  }))
  return nodes.every((n) => n.task) ? nodes : null
}

/**
 * Runs every node by `run(node, index) -> { ok, text }`: the ones whose dependencies are finished go together (up to `together` at once), then the next wave.
 * A part whose dependency failed is skipped, and a cycle is broken by running the first part left. Returns the nodes with `result` set.
 */
export async function schedule(nodes, run, together = LIMITS.together) {
  const state = nodes.map(() => 'pending')
  while (state.includes('pending')) {
    const finished = (j) => state[j] === 'done' || state[j] === 'failed' || state[j] === 'skipped'
    let ready = nodes.map((_, i) => i).filter((i) => state[i] === 'pending' && nodes[i].after.every(finished))
    if (!ready.length) ready = [state.indexOf('pending')] // a cycle
    const wave = ready.slice(0, together)
    for (const i of wave) state[i] = nodes[i].after.some((j) => state[j] !== 'done') ? 'skipped' : 'running'
    await Promise.all(
      wave
        .filter((i) => state[i] === 'running')
        .map(async (i) => {
          nodes[i].result = await run(nodes[i], i)
          state[i] = nodes[i].result.ok ? 'done' : 'failed'
        }),
    )
    for (const i of wave)
      if (state[i] === 'skipped') nodes[i].result = { ok: false, text: 'skipped: a part it needed did not finish' }
  }
  return nodes
}
