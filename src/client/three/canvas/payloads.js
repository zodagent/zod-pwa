// What went to the model with each message (the server sends it as a 'payload' event when a turn starts, and the token counts when it
// ends). Kept in memory for this session, by the message's id: the Details panel shows it, a message's notch opens it.
const byRun = new Map() // run id -> the latest payload of that run
const byMid = new Map() // message id -> its payload
const MAX = 60

export function notePayload(runId, payload) {
  byRun.set(runId, payload)
}
export function noteUsage(runId, usage) {
  const p = byRun.get(runId)
  if (p) p.usage = usage
}
export function attachPayload(runId, mid) {
  const p = byRun.get(runId)
  if (!p || !mid) return
  byMid.set(mid, p)
  while (byMid.size > MAX) byMid.delete(byMid.keys().next().value)
}
export const payloadOf = (m) => (m?.mid ? byMid.get(m.mid) : null) || null
