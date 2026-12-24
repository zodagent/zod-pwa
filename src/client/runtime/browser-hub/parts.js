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

/** The checks the decision model answers "no" to (a check it cannot judge is not counted): one yes/no question per check, asked together. */
async function lacking(decider, checks, question, state, signal) {
  if (!checks.length) return []
  const questions = Object.fromEntries(checks.map((c, k) => [`c${k}`, question(clip(c, 140))]))
  const p = await decider.judge(questions, state, signal)
  return p ? checks.filter((_, k) => p[`c${k}`] !== null && p[`c${k}`] < YES) : []
}

/** The things the person asked for that no part covers. */
export const uncovered = (decider, nodes, checks, signal) =>
  lacking(
    decider,
    checks,
    (c) =>
      `Is "${c}" (something the person asked for) done by at least one of the listed parts, or clearly part of one?`,
    { parts: nodes.map((n, i) => `${i + 1}. ${clip(n.task, 160)}`) },
    signal,
  )

/** The things asked for that the finished parts do not show done. */
export const unmet = (decider, nodes, checks, signal) =>
  lacking(
    decider,
    checks,
    (c) => `Do the results show that "${c}" was actually done (not only planned or attempted)?`,
    {
      results: nodes.map(
        (n, i) =>
          `${i + 1}. ${clip(n.task, 100)} -> ${n.result?.ok ? 'done' : 'not done'}: ${clip(n.result?.text, 200)}`,
      ),
    },
    signal,
  )

/** The parts that may run side by side: the decision model says, for each ready part, whether it can go while the others do (it neither needs nor changes what they do). */
export async function together(decider, wave, signal) {
  const questions = Object.fromEntries(
    wave.map((n, i) => [
      `t${i}`,
      `Part ${i + 1} ("${clip(n.task, 120)}"). Can it be done at the same time as the other listed parts, without needing what they produce and without changing the same thing?`,
    ]),
  )
  const p = await decider.judge(questions, { ready: wave.map((n, i) => `${i + 1}. ${clip(n.task, 160)}`) }, signal)
  if (!p) return wave // not asked: the runtime's own dependency order stands
  const yes = wave.filter((_, i) => p[`t${i}`] === null || p[`t${i}`] >= YES)
  return yes.length ? yes : wave.slice(0, 1)
}

/**
 * What to do about the parts that did not finish: the decision model says for each whether it was a passing problem (a limit, a timeout, a busy service) so that
 * the same part may be tried again, and whether it needs something only the person can give. { retry, ask } are lists of parts; the rest stay failed.
 */
export async function recoveryOf(decider, nodes, signal, again = 2) {
  const failed = nodes.filter((n) => n.state === 'failed')
  if (!failed.length) return { retry: [], ask: [] }
  const questions = {}
  failed.forEach((n, i) => {
    const seen = `Part ("${clip(n.task, 100)}") did not finish: "${clip(n.result?.text, 200)}".`
    questions[`r${i}`] =
      `${seen} Was this a passing problem (a limit, a timeout, a busy service), so that trying the same part again could work?`
    questions[`a${i}`] =
      `${seen} Does it fail because something only the person can give is missing (a name, a choice, a permission)?`
  })
  const p = await decider.judge(questions, { failed: failed.map((n) => clip(n.task, 120)) }, signal)
  if (!p) return { retry: [], ask: [] }
  const ask = failed.filter((_, i) => p[`a${i}`] >= YES)
  const retry = failed.filter((n, i) => !ask.includes(n) && p[`r${i}`] >= YES && (n.attempts || 0) < again)
  return { retry, ask }
}
