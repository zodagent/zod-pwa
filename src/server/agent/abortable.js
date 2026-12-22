// A promise that resolves when a run is stopped, and a way to stop listening. Used where a tool waits for a task it started: a stop of the
// run must stop that task (the command, the terminal) too, not leave it running until its time is up.
export function whenAborted(signal) {
  let off = () => {}
  const promise = new Promise((resolve) => {
    if (!signal) return
    if (signal.aborted) return resolve('aborted')
    const on = () => resolve('aborted')
    signal.addEventListener('abort', on, { once: true })
    off = () => signal.removeEventListener('abort', on)
  })
  return { promise, off }
}
