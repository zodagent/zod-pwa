// ── Recovery: what a run the last process left unfinished becomes ────────────────────────────────────────────────────
// A run whose journal does not end in `final` was cut off. A call that started and never finished is settled by its kind: a read-only one
// is safe to look at again (the policy sees it as an interrupted observation and decides), anything else is never redone: it is recorded as
// interrupted and the run is told. This is the property Pi gave: an unsafe tool is reported "interrupted", not run twice.
export function recover(journal, { reconnect = () => {} } = {}) {
  const out = []
  for (const { run, ended } of journal.runs()) {
    if (ended) continue
    const entries = journal.read(run)
    const done = new Set(entries.filter((e) => e.kind === 'result').map((e) => e.callId))
    const interrupted = entries.filter((e) => e.kind === 'act' && !done.has(e.callId))
    for (const a of interrupted) {
      const text = `[interrupted] ${a.capability} was cut off by a restart${a.replay === 'safe' ? '; it only reads, so it can be asked again' : ' and was not repeated, because it may have changed something'}.`
      journal.append(run, { kind: 'result', callId: a.callId, ok: false, interrupted: true, text })
      journal.append(run, { kind: 'message', message: { role: 'tool', tool_call_id: a.callId, content: text } })
    }
    // an assistant message that asked for tools whose answers were never written (cut off before the calls were even recorded): the model API
    // refuses a transcript with an unanswered call, so each gets the same interrupted answer
    const answered = new Set(
      entries.filter((e) => e.kind === 'message' && e.message.role === 'tool').map((e) => e.message.tool_call_id),
    )
    for (const e of entries)
      for (const tc of (e.kind === 'message' && e.message.tool_calls) || [])
        if (!answered.has(tc.id) && !interrupted.some((a) => a.callId === tc.id)) {
          const text = `[interrupted] ${tc.function.name} was cut off by a restart before it started, so it was not run.`
          journal.append(run, { kind: 'result', callId: tc.id, ok: false, interrupted: true, text })
          journal.append(run, { kind: 'message', message: { role: 'tool', tool_call_id: tc.id, content: text } })
          interrupted.push({ callId: tc.id, capability: tc.function.name, replay: 'unsafe' })
        }
    reconnect(run)
    out.push({
      run,
      interrupted: interrupted.map((a) => ({
        callId: a.callId,
        capability: a.capability,
        redoable: a.replay === 'safe',
      })),
    })
  }
  return out
}
