// Which model caused a step, in short names ("deepseek-v4.1-flash-1214", "jev-1.16"), for the quiet tag on a step's line and the sentence in its opened block.
// A call's `by` is { chose?: the decision model that chose the step, wrote?: the chat model that wrote the call }; an older chat has none. Pure.
import { shortModel } from './stamp.js'

/** The model on a step's line: the one that wrote the call (it is the last to touch it), else the one that chose it; '' when the chat is older than the record. */
export const stepModel = (r) => shortModel(r?.by?.wrote || r?.by?.chose || '')

/** The model on a folded line of several steps: the one model, or "2 models" when they differ; '' when none is known. */
export function groupModel(rows) {
  const names = [...new Set(rows.map(stepModel).filter(Boolean))]
  return names.length > 1 ? `${names.length} models` : names[0] || ''
}

/** The opened block's sentence: "Chosen by jev-1.16, written by deepseek-v4.1-flash-1214"; with only a chat model it chose and wrote the call itself. */
export function byLine(r) {
  const chose = shortModel(r?.by?.chose || ''),
    wrote = shortModel(r?.by?.wrote || '')
  if (chose && wrote && chose !== wrote) return `Chosen by ${chose}, written by ${wrote}`
  if (wrote || chose) return `Chosen and written by ${wrote || chose}`
  return ''
}
