// One request to the model provider, timed: the first byte and the whole answer are said as a row in the reply when the stream has been read.
// A chat model that is rate limited or silent is not waited on for ever: waits are short and capped, a model that has just failed is not asked again for 90
// seconds (the run says so at once, or uses the fallback model of Settings), and the timers keep time in a hidden tab (clock.js).
import { sleep } from './clock.js'
import { secs } from './harness.js'

const FIRST_BYTE_MS = 45000
const DOWN_MS = 90000
const TROUBLE = /^HTTP (402|429|5\d\d)|did not start answering|Failed to fetch|NetworkError|Load failed/

/** A busy provider (429) or a hiccup (503) is waited out, up to four times (its own Retry-After, else 1.5 s, 3 s, 6 s, 10 s). */
async function waitOut(first, again, st, retryMs, show) {
  let res = first
  for (let n = 0; (res.status === 429 || res.status === 503) && n < 4 && !st.signal.aborted; n++) {
    st.limits ||= [] // the provider said slow down: noted for the harness (the last twenty)
    st.limits.push(Date.now())
    if (st.limits.length > 20) st.limits.shift()
    const told = Number(res.headers?.get?.('retry-after')) || 0
    const wait = Math.min(told > 0 ? told * 1000 : retryMs * 2 ** n, 10000)
    if (n === 0)
      show(st, `The provider is busy (${res.status}): waiting and trying again, up to four times`, false, 0, {
        verb: 'Waiting',
      }) // one row, not one per try
    await sleep(wait)
    res = await again()
  }
  return res
}

/** A router id (the provider picks a model per request): the one that answered is kept for the rest of the run, so the steps of one job are not answered by different models. */
const isRouter = (model) => /^openrouter\/(free|auto)$/.test(model)
function bookOf(st) {
  st.pinBook ||= { model: '' }
  return st.pinBook
}
/** Keeps the model that answered, once, for the rest of the run (only a router's answer, and only one that took the tools). */
function keepPin(st, provider, answered, tooled, show) {
  const book = bookOf(st)
  if (!isRouter(provider.model) || !answered || book.model || !tooled) return
  book.model = answered
  show(st, `${answered} answered: keeping it for the rest of this run`, true, 0, { verb: 'Pinned' })
}

export function createRequester({ fetchImpl, retryMs, show }) {
  const down = { until: 0 } // the chat model failed at this time: not asked again before it

  /** One request to one model: waits out a busy provider, gives up on a silent one, and asks again without tools for a model that takes none. */
  async function attempt(st, { base, model, key }, messages, tools, toolChoice) {
    const post = async (withTools) => {
      const ctl = new AbortController()
      st.signal.addEventListener('abort', () => ctl.abort(), { once: true }) // Stop also ends a stream that has begun
      let late = false
      const timer = setTimeout(() => {
        late = true
        ctl.abort()
      }, FIRST_BYTE_MS)
      try {
        return await fetchImpl(`${base}/chat/completions`, {
          method: 'POST',
          signal: ctl.signal,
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
      } catch (e) {
        if (late) throw new Error(`the provider did not start answering within ${FIRST_BYTE_MS / 1000} seconds`)
        throw e
      } finally {
        clearTimeout(timer)
      }
    }
    let res = await waitOut(await post(true), () => post(true), st, retryMs, show)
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
      throw Object.assign(new Error(`HTTP ${res.status}${said ? `: ${said}` : ''}`), {
        holdOff: Number(res.headers?.get?.('retry-after')) || 0,
      })
    }
    return { res, used }
  }

  /** How long to leave the chat model alone after a failure: what the provider asked for, else a short wait for a rate limit, else the usual. */
  const holdFor = (e) =>
    e.holdOff
      ? Math.min(Math.max(e.holdOff * 1000, 15000), 120000)
      : /HTTP 429/.test(e.message)
        ? 45000
        : /HTTP 402/.test(e.message)
          ? 30 * 60000
          : DOWN_MS

  /** The model this run has settled on, when the provider is a router and one answered with tools; asked first, and let go at its first failure (the router is used again). */
  async function pinned(st, provider, messages, tools, toolChoice) {
    const book = bookOf(st)
    if (!isRouter(provider.model) || !book.model) return null
    try {
      return await attempt(st, { ...provider, model: book.model }, messages, tools, toolChoice)
    } catch (e) {
      if (st.signal.aborted) throw e
      show(st, `${book.model} did not answer: back to ${provider.model}`, false, 0, { verb: 'Pinned' })
      book.model = ''
      return null
    }
  }

  /** The chat model, unless it failed a moment ago; then the fallback model of Settings, or (without one) an answer at once instead of another long wait. */
  async function chatOrSpare(st, provider, messages, tools, toolChoice) {
    const fallback = String(st.settings?.llmFallbackModel || '').trim()
    const spare = fallback && fallback !== provider.model
    if (Date.now() < down.until && !spare)
      throw new Error(
        `the chat model is not answering right now (it failed a moment ago): ${secs(down.until - Date.now())} until it is tried again`,
      )
    if (Date.now() >= down.until) {
      try {
        const got = await attempt(st, provider, messages, tools, toolChoice)
        down.until = 0
        return got
      } catch (e) {
        if (!TROUBLE.test(String(e?.message)) || st.signal.aborted) throw e
        // how long to leave it alone: what the provider says, else a minute's limit is waited out quickly and anything else for longer
        const hold = holdFor(e)
        down.until = Date.now() + hold
        if (!spare) throw e
      }
    }
    show(st, `${provider.model} is not answering: using ${fallback} for now`, false, 0, { verb: 'Fallback' })
    return attempt(st, { ...provider, model: fallback }, messages, tools, toolChoice)
  }

  const ask = async (st, provider, messages, tools, toolChoice) =>
    (await pinned(st, provider, messages, tools, toolChoice)) || chatOrSpare(st, provider, messages, tools, toolChoice)

  return async function requestTurn(st, provider, messages, tools, toolChoice = null, label = 'The chat model') {
    const t0 = Date.now()
    const at = st.text.length // the row stands where this request's words begin
    const got = await ask(st, provider, messages, tools, toolChoice)
    // how long this request took: the first byte, then the whole answer (said when the stream has been read)
    const head = Date.now() - t0
    got.res.zodDone = (answered) => {
      keepPin(st, provider, answered, got.used.length > 0, show)
      const ms = Date.now() - t0
      st.times?.push({ kind: 'model', ms })
      show(st, `${label}: first word after ${secs(head)}, whole answer in ${secs(ms)}`, true, ms, { verb: 'Timed', at })
    }
    return { res: got.res, tools: got.used }
  }
}
