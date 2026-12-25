// The offline nervous system: small learned reflexes running on Zod's own signals, with no network, no model and no tool. It keeps no timer of its own: the page
// calls tick() when something happens or when nextBeatMs says to, and after a quiet stretch nextBeatMs is null (asleep) until wake(). Every reflex answers in the
// same envelope; authorize() is where the harness approves or rejects a recommendation. The clock, the listeners and the safety rules stay ordinary code: the
// reflexes add judgement to them, they do not replace them. A reflex whose package is missing or does not conform is simply not there.
import { authorize, conforms, load } from './decision.js'
import { SCHEMAS } from './session.js'

const BEAT_MS = { working: 2000, watching: 5000, quiet: 30000 }
const ASLEEP_AFTER = 6 // quiet beats in a row before the timer is dropped altogether
const PERIOD = { interaction: 18, resource: 3 } // how many ticks apart these may run when nothing else calls for them

/**
 * @param {{ packages: Record<string, any>, allowed?: Record<string, Set<string>>, keep?: number, now?: () => number }} o
 */
export function createNervousSystem({ packages, allowed = {}, keep = 80, now = () => Date.now() }) {
  const reflexes = {}
  const skipped = {}
  for (const [name, pkg] of Object.entries(packages)) {
    try {
      const bad = SCHEMAS[name]?.id === pkg.input_schema ? conforms(pkg) : `no ${pkg.input_schema} schema here`
      if (bad) skipped[name] = bad
      else reflexes[name] = load(pkg)
    } catch (e) {
      skipped[name] = String(e.message || e)
    }
  }
  const log = []
  const count = {}
  let arousal = 'quiet'
  let quiet = 0
  let asleep = false
  let n = 0
  let last = null

  /** Ask one reflex; returns its decision, or null if that reflex is not loaded. */
  function ask(name, reading) {
    const rt = reflexes[name]
    if (!rt) return null
    const env = rt.decide(SCHEMAS[name].from(reading))
    const gate = authorize(env, { allowed: allowed[name] })
    const d = {
      at: now(),
      tick: n,
      head: name,
      choice: env.candidates[env.best],
      isNull: env.isNull,
      margin: env.margin,
      confidence: env.confidence,
      approved: gate.approved,
    }
    log.push(d)
    if (log.length > keep) log.shift()
    count[name] = (count[name] || 0) + 1
    return d
  }

  /** The arousal the activity reflex asks for; without that reflex, the system stays watchful but never sleeps. */
  function settle(mode) {
    if (mode === 'active') return 'working'
    if (mode === 'waiting') return 'watching'
    return 'quiet'
  }

  return {
    skipped,
    loaded: () => Object.keys(reflexes),
    /** Something happened (the person came back, a message, a routine fell due): wake and look now. */
    wake() {
      asleep = false
      quiet = 0
    },
    /**
     * One look at the machine. `reading` is the sensor object (the same shape the simulator trains on); `event` says what is new.
     * @param {any} reading
     * @param {{ opened?: boolean, op?: boolean, obs?: boolean }} [event]
     */
    tick(reading, event = {}) {
      n++
      const out = []
      const push = (d) => d && out.push(d)
      const act = ask('activity', reading)
      push(act)
      arousal = act
        ? settle(act.choice === 'idle' ? 'idle' : act.choice === 'active' ? 'active' : 'waiting')
        : 'watching'
      quiet = arousal === 'quiet' ? quiet + 1 : 0
      asleep = act !== null && quiet >= ASLEEP_AFTER
      for (const d of relevant(ask, reading, event, n, arousal)) push(d)
      last = { reading, out }
      return { arousal, asleep, nextBeatMs: asleep ? null : BEAT_MS[arousal], decisions: out }
    },
    /** What is really going on inside, for a status line: counts, the latest decisions that did something, and the message the interaction reflex chose. */
    status() {
      const recent = log
        .filter((d) => !d.isNull)
        .slice(-8)
        .reverse()
      const say = last?.out.find((d) => d.head === 'interaction')
      return {
        arousal,
        asleep,
        ticks: n,
        count: { ...count },
        recent,
        message: say ? messageFor(say.choice, last.reading) : null,
      }
    },
  }
}

/** The reflexes that have something to look at this tick: initiative when anything is pending or the person is around, the others when their trigger is there. */
function relevant(ask, reading, event, n, arousal) {
  const out = []
  if (arousal !== 'quiet' || reading.pendingRoutines > 0 || reading.due < 10) out.push(ask('initiative', reading))
  if (event.op) out.push(ask('progress', reading))
  if (event.obs) out.push(ask('memory', reading))
  if (event.opened || n % PERIOD.interaction === 0) out.push(ask('interaction', reading))
  if (n % PERIOD.resource === 0) out.push(ask('resource', reading))
  return out
}

const plural = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`

const pendingLine = (q) => {
  const n = Math.round(q.pendingRoutines || 0)
  return n > 0 ? `${plural(n, 'routine')} pending.` : null
}
const resumeLine = (q) =>
  q.unfinished > 0
    ? `${plural(Math.round(q.unfinished), 'unfinished item')} from last time: want to pick up where you left off?`
    : null

/**
 * The words for what the interaction reflex chose to bring up: real numbers from real state, never invented. The reflex says whether and how to speak; if the topic it
 * picked has nothing true behind it, the next most useful true thing is said instead, or nothing.
 * @param {string} choice @param {any} q
 */
export function messageFor(choice, q) {
  switch (choice) {
    case 'show_pending':
      return pendingLine(q)
    case 'suggest_resume':
      return resumeLine(q) ?? pendingLine(q)
    case 'status_summary': {
      const pending = Math.round(q.pendingRoutines || 0)
      const parts = [
        pending > 0 ? `${plural(pending, 'routine')} pending` : 'no routines pending',
        q.providers ? 'a model is connected' : 'no model connected',
      ]
      return `${parts.join(', ')}.`
    }
    case 'acknowledge':
      return q.recentChange ? 'Noted.' : null // only when something really changed
    default:
      return null
  }
}
