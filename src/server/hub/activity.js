// What the server is busy with that a restart would cut off: runs the server started itself (a schedule, a sub-agent), which never go
// through the hub's chat registry. The updater waits for this (and for open chats) to be empty before it restarts the app by itself.
const active = new Set()
export const setRunActive = (runId, on) => (on ? active.add(runId) : active.delete(runId))
export const runsActive = () => active.size
