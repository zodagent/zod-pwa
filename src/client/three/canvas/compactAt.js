// The share of the model's memory at which a chat is compacted on its own, as the handle on the memory bar of the context message sets it. Pure, so it can be tested.

export const AT_MIN = 50
export const AT_OFF = 100 // the right end of the slider: never on its own

// what the older named choices meant
const OLD = { Auto: 80, Early: 60, Late: 90, Off: AT_OFF }

/** The percent in use: the slider's own value, else what the older choice meant, else 80. */
export function compactPercent(saved, oldChoice) {
  if (typeof saved === 'number' && Number.isFinite(saved)) return Math.max(AT_MIN, Math.min(AT_OFF, Math.round(saved)))
  return Object.hasOwn(OLD, String(oldChoice)) ? OLD[String(oldChoice)] : OLD.Auto
}

/** What a compaction set aside is marked in the window's own list: every message the server has, but the last `tail`. */
export function setAside(msgs, tail) {
  const kept = msgs.filter((m) => !m.local && !m.aside)
  for (const m of kept.slice(0, Math.max(0, kept.length - tail))) m.aside = true
}

/** What a compaction came to, in words. `k` writes a number of tokens. */
export function freedLine(j, k) {
  const how =
    j.by === 'decision model'
      ? `The decision model kept ${j.kept} of ${j.pieces} earlier pieces`
      : 'The decision model could not be asked, so the older part was summarised'
  return `Freed ${k(j.freed)} tokens: ${k(j.before)} is now ${k(j.after)}. ${how}`
}
