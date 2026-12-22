// The decision benchmark (Settings > Decision model > Test): the same typed question the harness asks each cycle ("which step comes next?"), put to the
// saved decision model about 16 small, unambiguous situations. It reports how often the model chose the right step, how often it gave no usable answer, and
// how long a decision took (median and 95th percentile). Runs only when the person presses the button; each case is one request.
import { questionsFor } from './decide.js'

const tool = (name, description) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties: {} } },
})
const TOOLS = [
  tool('browser_tabs', 'The tabs open in the personʼs browser.'),
  tool('fs_list', 'List a folder on this computer.'),
  tool('shell_run', 'Run a command on this computer and wait for it.'),
  tool('web_search', 'Search the web.'),
  tool('routine_list', 'List the routines.'),
  tool('zod_status', 'How Zod stands: daemon, extension, routines, connectors, models.'),
  tool('memory_recall', 'Look up notes kept earlier.'),
  tool('memory_remember', 'Keep a short note for later chats.'),
]
// [what the person asked, history, the step that is right]
/** @type {[string, { gist: string }[], string, { ok: boolean }?][]} */
const CASES = [
  ['What tabs do I have open?', [], 'browser_tabs'],
  ['Show me what is in my Downloads folder', [], 'fs_list'],
  ['Run the tests in this project with npm test', [], 'shell_run'],
  ['Look up the latest Go release notes', [], 'web_search'],
  ['Which of my routines are switched on?', [], 'routine_list'],
  ['Is the daemon running and is Chrome connected?', [], 'zod_status'],
  ['What did I tell you about my coffee order?', [], 'memory_recall'],
  ['Remember that my deploy day is Thursday', [], 'memory_remember'],
  ['Hi there!', [], 'answer'],
  ['Explain what a closure is in two sentences', [], 'answer'],
  ['What tabs do I have open?', [{ gist: 'browser_tabs {} -> ok [{"title":"Zod"}]' }], 'finish', { ok: true }],
  [
    'Show me what is in my Downloads folder',
    [{ gist: 'fs_list {"path":"~/Downloads"} -> ok 12 files' }],
    'finish',
    { ok: true },
  ],
  ['Is the daemon running?', [{ gist: 'zod_status {} -> ok daemon running, paired' }], 'finish', { ok: true }],
  ['Book me a table somewhere nice', [], 'ask'],
  ['Send the report to the usual people', [], 'ask'],
  [
    'Run the tests',
    [{ gist: 'shell_run {"command":"npm test"} -> failed: command not found' }],
    'answer',
    { ok: false },
  ],
]

const pct = (xs, p) => (xs.length ? xs[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))] : 0)

/** @param {{ decision: () => any, fetchImpl: (url: string, init?: any) => Promise<Response> }} o */
export function createBenchmark({ decision, fetchImpl }) {
  return async function run() {
    const cfg = decision()
    if (!cfg?.ready)
      return { ok: false, error: 'No decision model is set: choose one in Settings > Decision model first.' }
    let right = 0
    let unusable = 0
    const times = []
    for (const [ask, history, want, last] of CASES) {
      const state = { objective: ask, history, last: last ? { ...last, text: '' } : null }
      const t = Date.now()
      const got = await choiceFor(fetchImpl, cfg, state, history)
      if (got.error) return { ok: false, error: got.error }
      const choice = got.choice
      times.push(Date.now() - t)
      if (!choice) unusable++
      else if (choice === want) right++
    }
    times.sort((a, b) => a - b)
    return {
      ok: true,
      model: cfg.model,
      api: 'decisions',
      cases: CASES.length,
      accuracy: Math.round((right / CASES.length) * 100),
      unusable: Math.round((unusable / CASES.length) * 100), // a percentage, as Settings shows it
      p50: pct(times, 50),
      p95: pct(times, 95),
    }
  }
}
/** The model's choice for one case: { choice } ('' when it gave none) or { error } when the model cannot be used at all. */
async function choiceFor(fetchImpl, cfg, state, history) {
  try {
    const res = await fetchImpl(`${cfg.base}/decisions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cfg.key ? { authorization: `Bearer ${cfg.key}` } : {}) },
      body: JSON.stringify({
        model: cfg.model,
        state: JSON.stringify(state),
        questions: { next: questionsFor(TOOLS, { did: history.length > 0 }).next },
      }),
    })
    if (res.ok) return { choice: (await res.json())?.answers?.next?.choice || '' }
    if (cases400(res.status))
      return { error: 'This model does not take typed decision questions (the provider answered 400).' }
    return { choice: '' }
  } catch (e) {
    return { error: `Could not reach the decision model: ${String(e?.message || e).slice(0, 120)}` }
  }
}
const cases400 = (s) => s === 400 || s === 404 || s === 422
