// One request to the model provider, timed: the first byte and the whole answer are said as a row in the reply when the stream has been read.
import { secs } from './harness.js'

export function createRequester({ fetchImpl, retryMs, onDone }) {
  /** One request to the provider; a model that will not take tools is asked again without them. Returns { res, tools }. */
  return async function requestTurn(
    st,
    { base, model, key },
    messages,
    tools,
    toolChoice = null,
    label = 'The chat model',
  ) {
    const t0 = Date.now()
    const at = st.text.length // the row stands where this request's words begin
    const post = (withTools) =>
      fetchImpl(`${base}/chat/completions`, {
        method: 'POST',
        signal: st.signal,
        headers: {
          'content-type': 'application/json',
          ...(key ? { authorization: `Bearer ${key}` } : {}),
          'x-title': 'Zod',
        },
        body: JSON.stringify({
          model,
          stream: true,
          messages,
          ...(withTools && tools.length ? { tools, ...(toolChoice ? { tool_choice: toolChoice } : {}) } : {}),
        }),
      })
    let res = await post(true)
    // a busy provider (429) or a hiccup (503) is asked again, twice, before it counts as a failure
    for (
      let wait = retryMs;
      (res.status === 429 || res.status === 503) && wait <= retryMs * 2 && !st.signal.aborted;
      wait *= 2
    ) {
      await new Promise((r) => setTimeout(r, wait))
      res = await post(true)
    }
    let used = tools
    if (!res.ok && tools.length && (res.status === 400 || res.status === 422)) {
      used = [] // this model does not take tools: it answers without them
      res = await post(false)
    }
    if (!res.ok) {
      let said = ''
      try {
        said = (await res.json())?.error?.message || ''
      } catch {}
      throw new Error(`HTTP ${res.status}${said ? `: ${said}` : ''}`)
    }
    // how long this request took: the first byte, then the whole answer (said when the stream has been read)
    const head = Date.now() - t0
    res.zodDone = () => {
      const ms = Date.now() - t0
      st.times?.push({ kind: 'model', ms })
      onDone(st, `${label}: first word after ${secs(head)}, whole answer in ${secs(ms)}`, true, ms, {
        verb: 'Timed',
        at,
      })
    }
    return { res, tools: used }
  }
}
