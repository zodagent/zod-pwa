// ── What Zod says it is doing and has done: toasts for the notifications that just arrived ──────────────────────────────────────────
// The server says things with core/feedback.js (a notification file: a result or a problem stays in the bell, a "now doing this" is marked
// ephemeral and goes by itself). Every window turns the ones that are new into a toast, whether the work was started here or by the agent.
// Pure: it takes the notes and says which toasts to show; chatActions.js shows them.
/** The notes the bell shows: what was only "now doing this" is not in it. */
export const forBell = (notes) => notes.filter((n) => !n.ephemeral)
