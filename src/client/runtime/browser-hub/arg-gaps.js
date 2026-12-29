// When the decision model picks a tool and the chat model is made to write its arguments, the chat model cannot ask: it has to fill every field, and a
// value the person never gave (the new name in "rename this chat") gets filled with the request itself. So it is told to say "not given" with null,
// and a call with a null in it is not made: the person is asked for it instead.

/** What the chat model is told when it writes a tool's arguments. */
export const ARG_RULE =
  'Write only values the person gave or the results above show. A value the person did not give (a new name or title, a file, an address, a time) is missing: write null for it. Never repeat the request itself as a value and never guess one.'

/** The names of the arguments written as null (not given). */
export const unsaid = (args) =>
  Object.entries(args && typeof args === 'object' ? args : {})
    .filter(([, v]) => v === null)
    .map(([k]) => k)
