// What a step's record says about stopping it. Pure (the button is toolStop.js).

/** Was this step stopped by the person? (A saved chat keeps only the words of its result.) */
export const stepStopped = (r) => r.stopped === true || /^Stopped by the person\./.test(String(r.result || ''))

/** The id of the background process a finished shell_start left running, or '' (it is over, or this is another step). */
export function processOf(r, list) {
  if (r.name !== 'shell_start' || r.status === 'running') return ''
  const id = String(r.detail || r.result || '').match(/"id"\s*:\s*"([^"]+)"/)?.[1]
  return id && (list || []).some((p) => p.id === id && p.running) ? id : ''
}
