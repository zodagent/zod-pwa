// Sub-tasks: a decision may split a job into parts (a plan), each part is run by the same decision loop, and the parts that do not depend on each other run together.
// This file holds the pure parts: reading a plan the chat model wrote, and scheduling it. The loop itself, and everything that guards it (gate, budget), stay in harness.js.
export const LIMITS = { depth: 2, nodes: 12, parts: 6, together: 3 }

/** @typedef {{ task: string, after: number[], result?: { ok: boolean, text: string } }} PlanNode */

/**
 * The chat model's JSON as { nodes, checks }: nodes are [{ task, after }] (2 to 6 parts; `after` lists the parts that must finish first) and checks are the
 * separate things the person asked for, each a short phrase (what the plan and the result are measured against). Null when it is not a usable plan.
 * Both `{ "parts": [...], "checks": [...] }` and a bare list of parts are read.
 * @returns {{ nodes: PlanNode[], checks: string[] } | null}
 */
export function parsePlan(text) {
  const raw = String(text || '')
  const object = raw.indexOf('{') >= 0 && raw.indexOf('{') < (raw.indexOf('[') < 0 ? Infinity : raw.indexOf('['))
  const from = raw.indexOf(object ? '{' : '[')
  const to = raw.lastIndexOf(object ? '}' : ']')
  if (from < 0 || to <= from) return null
  let doc
  try {
    doc = JSON.parse(raw.slice(from, to + 1))
  } catch {
    return null
  }
  const list = Array.isArray(doc) ? doc : doc?.parts
  if (!Array.isArray(list) || list.length < 2 || list.length > LIMITS.parts) return null
  const nodes = list.map((x, i) => ({
    task: String(typeof x === 'string' ? x : x?.task || '')
      .trim()
      .slice(0, 200),
    after: [...new Set((Array.isArray(x?.after) ? x.after : []).map(Number))].filter(
      (j) => Number.isInteger(j) && j >= 0 && j < list.length && j !== i,
    ),
  }))
  const checks = (Array.isArray(doc?.checks) ? doc.checks : [])
    .map((c) => String(c).trim().slice(0, 160))
    .filter(Boolean)
    .slice(0, 10)
  return nodes.every((n) => n.task) ? { nodes, checks } : null
}

/** What the finished parts found, one short line each, for a part that is about to start (every finished part, not only the ones it declared). */
export const boardOf = (nodes, except) =>
  nodes
    .filter((n) => n !== except && n.result)
    .map((n) => `- ${n.task}: ${String(n.result.text).replace(/\s+/g, ' ').slice(0, 240)}`)
    .join('\n')

/**
 * Runs every node by `run(node, index) -> { ok, text }`. A node is the one record of a task: { task, after, state, attempts, result }, state being
 * pending | running | done | failed | skipped. The ones whose dependencies are finished are ready; the decision model, asked through `apart(ready)`, names which
 * of them may go together (the runtime runs them side by side, up to `limit`, and enforces the dependencies itself). A part whose dependency did not finish is
 * skipped, and a cycle is reported through `onCycle(node)` and broken by running the first part left. Nodes already finished are left alone, so the same
 * call runs the retries and the parts a recovery round added. Returns the nodes.
 * @param {any[]} nodes
 * @param {(node: any, i: number) => Promise<{ ok: boolean, text: string }>} run
 * @param {{ limit?: number, apart?: (wave: any[]) => Promise<any[]>, onCycle?: (node: any) => void, onChange?: (nodes: any[]) => void }} [options]
 */
export async function schedule(nodes, run, { limit = LIMITS.together, apart, onCycle, onChange } = {}) {
  for (const n of nodes) n.state ||= 'pending'
  onChange?.(nodes) // the window shows the parts as a checklist: told at the start, and whenever a part starts or ends
  const finished = (n) => n.state === 'done' || n.state === 'failed' || n.state === 'skipped'
  while (nodes.some((n) => n.state === 'pending')) {
    let ready = nodes.filter((n) => n.state === 'pending' && n.after.every((j) => finished(nodes[j])))
    if (!ready.length) {
      ready = [nodes.find((n) => n.state === 'pending')] // a cycle: nothing can start
      onCycle?.(ready[0])
    }
    let wave = ready.slice(0, limit)
    if (wave.length > 1 && apart) {
      const chosen = (await apart(wave)).filter((n) => wave.includes(n))
      wave = chosen.length ? chosen : wave.slice(0, 1)
    }
    for (const n of wave) n.state = n.after.some((j) => nodes[j].state !== 'done') ? 'skipped' : 'running'
    onChange?.(nodes)
    await Promise.all(
      wave
        .filter((n) => n.state === 'running')
        .map(async (n) => {
          n.attempts = (n.attempts || 0) + 1
          n.result = await run(n, nodes.indexOf(n))
          n.state = n.result.ok ? 'done' : 'failed'
          onChange?.(nodes)
        }),
    )
    for (const n of wave)
      if (n.state === 'skipped') n.result = { ok: false, text: 'skipped: a part it needed did not finish' }
  }
  return nodes
}

/** Puts a finished part back to be run again (and the parts that were skipped for lack of it). */
export function reopen(nodes, node) {
  node.state = 'pending'
  for (const n of nodes) if (n.state === 'skipped' && n.after.includes(nodes.indexOf(node))) n.state = 'pending'
}
