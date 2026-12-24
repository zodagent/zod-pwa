// How long one run of the decided loop may go on. It used to stop after 12 steps whatever happened; now it stops when it is done (the decision model's own
// judgment), stuck, or repeating itself (all in decide.js and harness.js), and otherwise at a budget: time, model calls (the cost: each is a paid request) and,
// as a backstop, steps. The limits are settings (runSeconds, runModelCalls, runSteps), so the person or the agent can raise or lower them.
export const DEFAULTS = { seconds: 300, calls: 80, steps: 40 }

const within = (v, lo, hi, fallback) => {
  const n = Number(v)
  return Number.isFinite(n) && n >= lo && n <= hi ? n : fallback
}

/** @returns {{ over: (st: { times: any[] }, step: number) => string, limits: { seconds: number, calls: number, steps: number } }} */
export function budgetOf(settings = {}, now = () => Date.now()) {
  const limits = {
    seconds: within(settings.runSeconds, 20, 3600, DEFAULTS.seconds),
    calls: within(settings.runModelCalls, 4, 1000, DEFAULTS.calls),
    steps: within(settings.runSteps, 1, 200, DEFAULTS.steps),
  }
  const began = now()
  return {
    limits,
    /** '' while there is budget left, else what ran out. */
    over(st, step) {
      if (step >= limits.steps) return `${limits.steps} steps`
      if (now() - began >= limits.seconds * 1000) return `${limits.seconds} seconds`
      if ((st.times?.length || 0) >= limits.calls) return `${limits.calls} model calls`
      return ''
    },
  }
}
