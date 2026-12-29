// A browser batch, a screen batch or a script, opened: ONE readable line per sub-step ("Opened google.com/maps", "Waited 3s", "Took a screenshot"), read from what it was given
// (args.steps) and what it answered (result.steps: { ok, op, result, error }). The raw JSON stays behind the step's Details fold. Pure.
import { subStepWords } from './toolWords.js'

const clip = (v, n) => {
  const s = String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

/**
 * @param {string} name browser_batch, computer_batch or run_script
 * @param {any} args what it was given
 * @param {any} parsed what it answered, as an object when it was JSON
 * @returns {{ text: string, state: 'ok' | 'failed' | 'notrun' | 'unknown', note: string }[]}
 */
export function batchSteps(name, args, parsed) {
  const given = Array.isArray(args?.steps) ? args.steps : [],
    got = Array.isArray(parsed?.steps) ? parsed.steps : [],
    n = Math.max(given.length, got.length),
    out = []
  for (let i = 0; i < n; i++) out.push(oneStep(name, given[i] || {}, got[i], parsed, got.length))
  return out
}

/** One sub-step: its sentence, and how it went (it ran and worked, it failed, it was not reached because the batch stopped, or nothing says). */
function oneStep(name, step, res, parsed, ran) {
  const [verb, subj] = subStepWords(name, step, res?.op),
    text = `${verb} ${subj}`.trim()
  if (!res) {
    const stopped = parsed?.stopped === true
    return { text, state: parsed && (stopped || ran) ? 'notrun' : 'unknown', note: stopped ? 'not run' : '' }
  }
  const failed = res.ok === false || !!res.error,
    r = res.result && typeof res.result === 'object' ? res.result : {},
    title = r.after?.title || r.title
  return {
    text,
    state: failed ? 'failed' : 'ok',
    note: failed ? clip(res.error || r.error || 'it did not work', 90) : title ? `“${clip(title, 50)}”` : '',
  }
}

/** What a result says in one line when it is a batch: "3 steps: 2 worked, 1 failed". */
export function batchGist(steps) {
  const bad = steps.filter((s) => s.state === 'failed').length,
    ok = steps.filter((s) => s.state === 'ok').length
  return `${steps.length} ${steps.length === 1 ? 'step' : 'steps'}: ${ok} worked${bad ? `, ${bad} failed` : ''}`
}
