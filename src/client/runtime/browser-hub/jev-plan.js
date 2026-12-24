// A plan the decision model builds itself. It cannot write text, but it can answer a closed question about each thing Zod can do: "does this job need that?".
// Each yes becomes a part (a task record: create_task); the parts' order comes from the dependency questions of parts.js (add_dependency) and what is not
// shown done afterwards from its recovery rounds. The chat model writes nothing here: a part is described from the tool it stands for, and its own decision
// loop then picks the exact steps. Null when fewer than two things are needed (then the job is not a plan, or the chat model is consulted to write one).
import { LIMITS } from './planner.js'

const NEEDED = 0.6
const clip = (s, n) => String(s).replace(/\s+/g, ' ').slice(0, n)
const firstClause = (s) => clip(String(s).split(/[.;:\n]/)[0], 90)

/** @returns {Promise<{ nodes: { task: string, after: number[], tool: string }[], checks: string[] } | null>} */
export async function planByJev(decider, objective, tools, signal) {
  if (!decider?.judge) return null
  const list = tools.map((t) => t.function)
  const questions = Object.fromEntries(
    list.map((f, i) => [
      `n${i}`,
      `Does the job need "${f.name}" (${firstClause(f.description || f.name)}) as a step of its own?`,
    ]),
  )
  const p = await decider.judge(questions, { job: clip(objective, 600) }, signal)
  if (!p) return null
  const chosen = list
    .map((f, i) => ({ f, p: p[`n${i}`] }))
    .filter((x) => x.p !== null && x.p >= NEEDED)
    .sort((a, b) => b.p - a.p)
    .slice(0, LIMITS.parts)
  if (chosen.length < 2) return null
  const nodes = chosen.map(({ f }) => ({
    task: `The part of the job that needs ${firstClause(f.description || f.name)}`,
    after: [],
    tool: f.name,
  }))
  return { nodes, checks: nodes.map((n) => n.task) }
}
