// What a tool's `context` argument is when nothing cancels it. A run's own cancellation travels as `context.abortSignal` (loop.js).
export const BACKGROUND_CONTEXT = Object.freeze({})
