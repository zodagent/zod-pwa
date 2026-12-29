// A run that is going in circles used to end with a report of "the route that is left". The person then had to say "do it" and got the same report again.
// Now the run takes that route first: the decision model is told, for one step, to choose something not tried yet (the "stuck" verdict is not asked of
// that step), and only when the routes are used up does the run end with an account of what was tried.

export const MAX_REROUTES = 2
const NOTE =
  'Going in circles: the next step must be a route not tried yet (another tool of the family, the page of the item itself, or the screen with computer_screenshot and computer_click). Do not repeat a step.'

/** A stuck verdict that may still be turned into a new route (the run has not used up its reroutes). */
export const mayReroute = (run, d) => !!d.stuck && (run.reroutes || 0) < MAX_REROUTES

/**
 * Takes a new route instead of ending: the note goes into the history the decision model reads, and the run marks where the history stood, so that the
 * next decision (and only that one) is not cut short by the same verdict. Returns {} (the loop goes round again).
 */
export function reroute(run, d, showDecision) {
  run.reroutes = (run.reroutes || 0) + 1
  run.history.push({ gist: NOTE })
  run.reroutedAt = run.history.length
  showDecision(
    run.st,
    `Going in circles (${d.why}): taking a route not tried yet, ${run.reroutes} of ${MAX_REROUTES}`,
    false,
    d.ms,
  )
  return {}
}
