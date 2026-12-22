// Is the engine in the middle of work? A backup or a restore must not run under a run or a command. The host says how to tell.
let probe = () => false
export const setBusyProbe = (fn) => {
  probe = fn
}
export const isBusy = () => {
  try {
    return !!probe()
  } catch {
    return false
  }
}
