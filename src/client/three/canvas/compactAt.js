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

/** Is a chat that fills `share` (0 to 1) of the memory due? Never when the slider is at Off. */
export const compactDue = (percent, share) => percent < AT_OFF && share * 100 >= percent
