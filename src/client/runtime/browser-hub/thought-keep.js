// The model's thinking, as it streams: told to the window (a 'thinking' event) and kept on the run, so the reply that is saved carries it and a reloaded chat still shows it.
import { joinThought } from '../../../shared/thought-join.js'

/** One piece of thinking (as the model wrote it, with its own spaces and line breaks). */
export function thinking(st, emit, piece) {
  st.start()
  st.thought = joinThought(st.thought, piece)
  emit(st.runId, { kind: 'thinking', runId: st.runId, mid: st.mid, text: piece })
}
