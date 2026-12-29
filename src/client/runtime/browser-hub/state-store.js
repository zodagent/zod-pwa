// The typed state a controller would read (research/full-harness/MODEL_CONTROL_ARCHITECTURE.md §3), built so far only for the decision records: facts (what a tool returned, by tool and
// arguments), EPOCH counters (how many things that could change the world have run, per class of thing) and a few counts. It is fed from the run's own history lines and keeps
// ids and numbers, never text: an arguments or result string becomes a hash, so nothing the person typed can leave through it. Nothing reads it to decide anything yet.
import { riskOf } from './agent-tools.js'

export const CLASSES = ['files', 'chat', 'settings', 'browser', 'shell', 'memory', 'other']
const LINE = /^(\S+) (.*) -> (ok|failed): ([\s\S]*)$/
const FACTS = 64 // the latest facts are kept

/** FNV-1a, 32 bits: a stable id for a name, an argument string or a result, as a number. */
export function hash(s) {
  let h = 0x811c9dc5
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0
  return h
}

/** The class of thing a tool touches (what an epoch counts). */
export function classOf(name) {
  if (/^fs_/.test(name)) return 'files'
  if (/^(chat_|chats_)/.test(name)) return 'chat'
  if (/^zod_|^library_|^wallpaper_/.test(name)) return 'settings'
  if (/^browser_/.test(name)) return 'browser'
  if (/^shell_/.test(name)) return 'shell'
  if (/^memory_/.test(name)) return 'memory'
  return 'other'
}

export function createStateStore() {
  const epochs = Object.fromEntries(CLASSES.map((c) => [c, 0]))
  const facts = [] // oldest first
  const s = { seen: 0, calls: 0, writes: 0 }

  /** Take in one history line ("name args -> ok: result"); lines that are not tool results (plan parts) are skipped. */
  function observe(gist) {
    const m = LINE.exec(String(gist))
    if (!m) return false
    const [, name, args, ok, result] = m
    s.calls++
    // a call that could change something bumps the epoch of its class; a looking-only call does not
    const writes = riskOf(name) !== 'safe'
    if (writes) {
      s.writes++
      epochs[classOf(name)]++
    }
    const fact = {
      name,
      args: hash(args),
      result: hash(result),
      size: result.length,
      ok: ok === 'ok',
      at: s.calls,
      writes: s.writes,
      epoch: { ...epochs },
    }
    const before = lastOf(name, fact.args)
    fact.changed = before ? (before.result === fact.result ? 0 : 1) : -1 // -1: no earlier call with the same arguments to compare
    facts.push(fact)
    if (facts.length > FACTS) facts.shift()
    return true
  }
  const lastOf = (name, args) => facts.findLast((f) => f.name === name && (args === undefined || f.args === args))

  return {
    observe,
    /** Take in every history entry not yet seen (history only grows within a run). */
    sync(history) {
      let n = 0
      for (; s.seen < history.length; s.seen++) if (observe(history[s.seen].gist)) n++
      return n
    },
    lastOf,
    /** The newest fact (what the last tool result was), or undefined. */
    latest: () => facts.at(-1),
    /** What is known about how fresh the latest result of this tool is: calls since, changing calls since (all, and in its own class), and how often repeats of it changed. */
    freshness(name) {
      const f = lastOf(name)
      if (!f) return null
      const same = facts.filter((x) => x.name === name)
      return {
        age: s.calls - f.at,
        writesSince: s.writes - f.writes,
        classWritesSince: epochs[classOf(name)] - f.epoch[classOf(name)],
        calls: same.length,
        changedRepeats: same.filter((x) => x.changed === 1).length,
        ok: f.ok,
        size: f.size,
      }
    },
    /** Numbers only: what a decision record keeps of the whole store. */
    snapshot() {
      return {
        nFacts: facts.length,
        calls: s.calls,
        writes: s.writes,
        ...Object.fromEntries(CLASSES.map((c, i) => [`e${i}`, epochs[c]])),
      }
    },
  }
}
