// What came of asking for the computer's folder window, in words. Pure, so it can be tested.

const TYPE_IT = 'type it instead: /folder ~/Documents'

/** `status` is the daemon's (/api/daemon), `answer` what it said to the pick (null when it was not asked). Gives { path }, { error }, or {} when the person closed the window.
 *  The chat shows one line of an error, so what to do comes before why. */
export function pickOutcome(status, answer) {
  if (!status?.paired) return { error: 'Choosing a folder needs the Zod daemon: install and pair it first' }
  if (status.remote) return { error: `Your daemon is on another computer, so ${TYPE_IT}` }
  if (answer?.ok && answer.path) return { path: String(answer.path) }
  if (answer?.cancelled) return {}
  const why = String(answer?.error || '')
  if (/not in the daemon's hub yet|not available in the browser/i.test(why))
    return { error: `Update your Zod daemon to get the folder window, or ${TYPE_IT}` }
  if (/already open/i.test(why)) return { error: why }
  return { error: `No folder window opened, so ${TYPE_IT}${why ? ` (${why})` : ''}` }
}
