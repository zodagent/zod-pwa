// When the decision model picks a tool and the chat model is made to write its arguments, the chat model cannot ask: it has to fill every field, and a
// value the person never gave (the new name in "rename this chat") gets filled with the request itself. So it is told to say "not given" with null,
// and a call with a null in it is not made: the person is asked for it instead.

/** What the chat model is told when it writes a tool's arguments. */
export const ARG_RULE =
  'Write only values the person gave or the results above show. A value the person did not give (a new name or title, a file, an address, a time) is missing: write null for it. Never repeat the request itself as a value and never guess one.'

/** A word the model writes when it means "nothing": the text "null" is as much a gap as null itself (it was sent on as a chat id and refused). */
export const isGap = (v) => v === null || (typeof v === 'string' && /^\s*(null|undefined)\s*$/i.test(v))

/** Arguments a tool fills in itself when they are left out (the chat you are in), so leaving them out is not a gap to ask the person about. */
const FILLED = { chat_manage: ['id'], zod_open: ['chat'] }

/** The names of the arguments written as null (not given). */
export const unsaid = (args, tool = '') =>
  Object.entries(args && typeof args === 'object' ? args : {})
    .filter(([k, v]) => isGap(v) && !FILLED[tool]?.includes(k))
    .map(([k]) => k)

/** A tool call's arguments from the text the model wrote: an object, or {} when it is not one. */
export function parseArgs(text) {
  try {
    const v = JSON.parse(text || '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch {
    return {}
  }
}
