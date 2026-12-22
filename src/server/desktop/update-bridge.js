// The one door by which the agent and routines look for an update and fetch it: the updater (desktop/updater.js) owns the checks and the
// download, and binds itself here when it starts. Nothing is possible before then (a headless run has no updater).
let bound = null
export const bindUpdater = (u) => {
  bound = u
}
/** The running updater, or null. */
export const boundUpdater = () => bound
