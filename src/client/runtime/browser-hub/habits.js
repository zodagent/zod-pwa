// Habits (shadow): for a request the person has made before, what did the harness do, and would doing the same again have been right? A request becomes a 32-bit fingerprint (a
// SimHash of its words, so "list my chats" and "list chats" are the same one and a near-miss is a few bits away); beside it the run's tool sequence (names only, never arguments or
// words) is kept on this device. At the end of a run the host compares what the run really did with what the nearest habit would have done and notes only the NUMBERS: whether
// a habit was known, how near, how often seen, whether the sequences matched. Nothing here changes a run. It exists to measure, before anything replays anything, how repetitive the
// person's work is, which is what decides whether a replaying System 3 could save model requests (research/full-harness/CONTROL_COVERAGE.md step 5).
import { hash } from './state-store.js'

const FILE = 'habits/shadow.json'
const KEEP = 200
const NEAR = 3 // bits of 32 that may differ for two requests to count as the same one
const STOP = new Set(
  'the and for you please can could with that this from what how are was have has will your all any just then also'.split(
    ' ',
  ),
)
const LINE = /^(\S+) .* -> (ok|failed): /

/** The words of a request that carry its meaning: three letters or more, not a filler, at most forty, each once. */
export const wordsOf = (text) =>
  [
    ...new Set(
      (
        String(text)
          .toLowerCase()
          .match(/[\p{L}\p{N}]{3,}/gu) || []
      ).filter((w) => !STOP.has(w)),
    ),
  ].slice(0, 40)

/** A 32-bit SimHash of the words: requests that share most words differ in few bits. 0 for a request with no such words. */
export function fingerprint(text) {
  const w = wordsOf(text)
  if (!w.length) return 0
  const votes = new Array(32).fill(0)
  for (const word of w) {
    const h = hash(word)
    for (let i = 0; i < 32; i++) votes[i] += (h >>> i) & 1 ? 1 : -1
  }
  let fp = 0
  for (let i = 0; i < 32; i++) if (votes[i] > 0) fp |= 1 << i
  return fp >>> 0
}

export function distance(a, b) {
  let x = (a ^ b) >>> 0
  let n = 0
  while (x) {
    n += x & 1
    x >>>= 1
  }
  return n
}

/** The tool names of a run, in order, from its history lines ("name args -> ok|failed: result"); plan parts and other lines are skipped. */
export const sequenceOf = (history) => history.map((h) => LINE.exec(String(h.gist))?.[1]).filter(Boolean)

/** The calls of a run with their arguments, in order, from the messages it sent to the model: [{ name, args }]. */
export function callsOfMessages(messages) {
  const out = []
  for (const m of messages || [])
    for (const c of m.tool_calls || []) {
      try {
        out.push({ name: c.function.name, args: JSON.parse(c.function.arguments || '{}') || {} })
      } catch {}
    }
  return out
}

/** How many leading steps two sequences share. */
const prefix = (a, b) => {
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n
}

export function createHabits({ files }) {
  const load = async () => {
    try {
      const all = JSON.parse((await files.read(FILE)) || '[]')
      return Array.isArray(all) ? all : []
    } catch {
      return []
    }
  }

  return {
    /** The nearest habit for a request: { fp, dist, n, seq } or null when there is none within NEAR bits. Only runs that went well are kept as habits. */
    async find(text) {
      const fp = fingerprint(text)
      if (!fp) return null
      let best = null
      for (const h of await load()) {
        const d = distance(fp, h.fp)
        if (d <= NEAR && (!best || d < best.dist || (d === best.dist && h.n > best.n)))
          best = { fp: h.fp, dist: d, n: h.n, seq: h.seq, calls: h.calls }
      }
      return best
    },
    /** Keep a run that went well as the habit for its request (the same request again makes the habit surer; a different sequence replaces it). */
    async learn(text, seq, calls = null) {
      const fp = fingerprint(text)
      if (!fp || !seq.length) return
      const all = await load()
      const at = all.findIndex((h) => distance(fp, h.fp) <= NEAR)
      const kept = calls ? { calls } : {} // the arguments are kept only when replay is on (they may hold what the person typed), and only on this device
      if (at >= 0) {
        const same = all[at].seq.join() === seq.join()
        all[at] = { fp, seq, n: same ? all[at].n + 1 : 1, ...kept }
      } else all.push({ fp, seq, n: 1, ...kept })
      await files.write(FILE, JSON.stringify(all.slice(-KEEP)))
    },
  }
}

/**
 * What to note for a finished run, as numbers, given the habit looked up at its start (or null): known (a habit existed), dist, seen (times it had been seen), plen / alen (steps the
 * habit predicted / the run took), pre (leading steps in common) and match (1 when the whole sequence is the same).
 */
export function habitRow(habit, seq) {
  if (!habit) return { known: 0, dist: -1, seen: 0, plen: 0, alen: seq.length, pre: 0, match: 0 }
  const pre = prefix(habit.seq, seq)
  return {
    known: 1,
    dist: habit.dist,
    seen: habit.n,
    plen: habit.seq.length,
    alen: seq.length,
    pre,
    match: pre === seq.length && pre === habit.seq.length ? 1 : 0,
  }
}
