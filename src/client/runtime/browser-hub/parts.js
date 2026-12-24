// The checks on a plan, all yes/no questions for the decision model (closed questions are what it is good at; the chat model wrote the plan and is not asked to
// grade it): which parts need which (so they run in the right order), whether every thing the person asked for is covered by a part, and, when the parts have
// finished, whether the evidence shows each thing was done. Each returns nothing to change when the decision model cannot be asked.
const YES = 0.5
const clip = (s, n) => String(s).replace(/\s+/g, ' ').slice(0, n)

/** Adds to each part the earlier parts whose result it needs (the decision model's judgment, on top of what the chat model wrote). */
export async function readDependencies(decider, nodes, signal) {
  const questions = {}
  nodes.forEach((n, i) => {
    for (let j = 0; j < i; j++)
      questions[`d${i}_${j}`] =
        `Part ${i + 1} ("${clip(n.task, 120)}"). Part ${j + 1} ("${clip(nodes[j].task, 120)}"). Can part ${i + 1} only be done properly after seeing what part ${j + 1} found or made (does it use, depend on or build on its result)?`
  })
  if (!Object.keys(questions).length) return
  const p = await decider.judge(questions, { parts: nodes.map((n, i) => `${i + 1}. ${clip(n.task, 160)}`) }, signal)
  if (!p) return
  nodes.forEach((n, i) => {
    for (let j = 0; j < i; j++) if (p[`d${i}_${j}`] >= YES && !n.after.includes(j)) n.after.push(j)
  })
}

/** The things the person asked for that no part covers. */
export async function uncovered(decider, nodes, checks, signal) {
  if (!checks.length) return []
  const questions = Object.fromEntries(
    checks.map((c, k) => [
      `c${k}`,
      `Is "${clip(c, 140)}" (something the person asked for) done by at least one of the listed parts, or clearly part of one?`,
    ]),
  )
  const p = await decider.judge(questions, { parts: nodes.map((n, i) => `${i + 1}. ${clip(n.task, 160)}`) }, signal)
  return p ? checks.filter((_, k) => p[`c${k}`] !== null && p[`c${k}`] < YES) : []
}

/** The things asked for that the finished parts do not show done. */
export async function unmet(decider, nodes, checks, signal) {
  if (!checks.length) return []
  const questions = Object.fromEntries(
    checks.map((c, k) => [
      `c${k}`,
      `Do the results show that "${clip(c, 140)}" was actually done (not only planned or attempted)?`,
    ]),
  )
  const results = nodes.map(
    (n, i) => `${i + 1}. ${clip(n.task, 100)} -> ${n.result?.ok ? 'done' : 'not done'}: ${clip(n.result?.text, 200)}`,
  )
  const p = await decider.judge(questions, { results }, signal)
  return p ? checks.filter((_, k) => p[`c${k}`] !== null && p[`c${k}`] < YES) : []
}
