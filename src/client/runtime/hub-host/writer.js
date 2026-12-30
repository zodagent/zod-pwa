// The writer seam (research/full-harness/HUB_HOST_CONTRACT.md 3a, 3c). A caller that brings its own model (an MCP client such as Claude Code) does not give the hub a key: the hub's
// decision models choose every step that needs no words, and wherever a step does need words (the reply, the arguments of a call, a consulted step, a plan, a summary) the run
// waits here, and the caller's model is asked. This is the step API: one ask at a time, answered by the caller's next call (`zod_next`).
//
// The run itself is the same chat run as ever (chat.js); the only change in it is that its request for words goes to `st.writer.turn(...)` instead of the provider, and a tool the
// caller owns goes to `st.writer.call(...)`. The ask is built compact on purpose: the caller pays for every token it reads, and the decision model has already done the thinking.
//
// Hub files touched for this: chat.js (the two hooks), chat-words.js (askModel moved out and made writer-aware), index.js (a caller on handle).

const clip = (s, n) => (String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s))

/** What each request label of the harness is, as an ask kind. */
export function kindOf(label, forced, tools) {
  if (forced) return 'args'
  if (/^Planning/.test(label)) return 'plan'
  if (/^Consulting/.test(label)) return 'step'
  if (/^Writing (the reply|a sub-task)/.test(label)) return 'reply'
  return tools.length ? 'step' : 'reply'
}

const INSTRUCTION = {
  reply: 'Write the reply to the person now, in plain words.',
  args: 'Call the tool below with its arguments filled in from the request.',
  step: 'Choose the next step: call one of the tools below, or answer in words if nothing more is needed.',
  plan: 'Answer with only the JSON asked for.',
}

const RETURNED = '[a tool returned]'
const isResult = (m) => m.role === 'tool' || (m.role === 'user' && String(m.content).startsWith(RETURNED))
const isSteps = (m) => isResult(m) || (m.role === 'user' && String(m.content).startsWith('[The parts of the job'))

/** The part of a harness conversation a caller needs: the request, what the steps returned, and what the harness asks now. Not Zod's own system prompt, not the earlier chat. */
export function compactAsk(messages, { max = 600 } = {}) {
  const at = messages.map((m, i) => (m.role === 'user' && !isSteps(m) ? i : -1)).reduce((a, b) => Math.max(a, b), -1)
  const request = at >= 0 ? String(messages[at].content || '') : ''
  const after = messages.slice(at + 1)
  const asks = after
    .filter((m) => m.role === 'system')
    .map((m) => String(m.content || ''))
    .join('\n')
  // the harness's brief for a reply already lists what the steps returned; only a request that does not (a step to choose) needs them said
  const steps = /What the steps returned/.test(asks)
    ? []
    : after
        .filter(isSteps)
        .slice(-6)
        .map((m) =>
          clip(
            String(m.content || '')
              .replace(RETURNED, '')
              .replace(/\s+/g, ' ')
              .trim(),
            400,
          ),
        )
  // an ask for words that is not about a chat (a plan) carries its own system text: that is the instruction
  const system0 = messages[0]?.role === 'system' && at === 1 ? String(messages[0].content || '') : ''
  const own = system0.length < 1500 && !/^You are Zod/i.test(system0) ? system0 : ''
  return {
    request: clip(request, max * 3),
    ...(steps.length ? { steps } : {}),
    ask: clip([own, asks].filter(Boolean).join('\n'), max * 3),
  }
}

/** The talk before the request of a chat (the last few turns), for a listener that has no context of its own. */
function earlierOf(messages) {
  const talk = messages.filter(
    (m) =>
      (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim() && !isSteps(m),
  )
  const earlier = talk
    .slice(0, -1)
    .slice(-6)
    .map((m) => `${m.role}: ${clip(m.content.replace(/\s+/g, ' '), 300)}`)
  return earlier.length ? { earlier } : {}
}

/** A chat-completions stream that says what the caller answered: its words and its tool calls. */
export function streamOf({ text = '', calls = [] }) {
  const chunk = (delta) => `data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`
  let body = ''
  if (text) body += chunk({ content: text })
  calls.forEach((c, i) => {
    const args = typeof c.arguments === 'string' ? c.arguments : JSON.stringify(c.arguments ?? c.args ?? {})
    body += chunk({
      tool_calls: [{ index: i, id: c.id || `caller_${i}`, function: { name: c.name, arguments: args } }],
    })
  })
  return new Response(`${body}data: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } })
}

/**
 * One writer per caller run. `ask(payload)` is how it reaches the caller: it returns a promise that the caller's next call resolves. The run's own code never knows the difference
 * from a provider: `turn` returns what requestTurn returns ({ res, tools }), `words` returns text.
 * @param {{ owned?: Array<{name: string, description?: string, parameters?: object}>, onAsk?: (a: any) => void, answerTimeoutMs?: number, idPrefix?: string, history?: boolean, label?: string }} [o]
 */
export function createWriter({
  owned = [],
  onAsk = () => {},
  answerTimeoutMs = 10 * 60 * 1000,
  idPrefix = '',
  label = '',
  history = false,
} = {}) {
  const own = new Map(owned.map((t) => [t.name, t]))
  const stats = { asks: 0, byKind: {}, askChars: 0, answerChars: 0, calls: 0 }
  let seq = 0
  let chain = Promise.resolve() // one ask at a time: parts of a plan that run together queue up here (the caller is one model)
  const waiting = new Map() // ask id -> { resolve, reject, timer }
  let pending = null // the ask that is out now

  function ask(kind, payload, signal) {
    const run = () =>
      new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        const id = `${idPrefix}a${++seq}`
        const a = { id, kind, ...payload }
        stats.asks++
        stats.byKind[kind] = (stats.byKind[kind] || 0) + 1
        stats.askChars += JSON.stringify(a).length
        const done = (fn) => (v) => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', gone)
          waiting.delete(id)
          pending = null
          fn(v)
        }
        const gone = () => done(reject)(Object.assign(new Error('aborted'), { name: 'AbortError' }))
        const timer = setTimeout(() => done(reject)(new Error('the caller did not answer in time')), answerTimeoutMs)
        signal?.addEventListener('abort', gone, { once: true })
        waiting.set(id, { resolve: done(resolve), reject: done(reject) })
        pending = a
        onAsk(a)
      })
    const next = chain.then(run, run)
    chain = next.catch(() => {})
    return next
  }

  return {
    label,
    stats,
    owns: (name) => own.has(name),
    ownedTools: () => [...own.values()],
    /** The ask that is out now (the caller has not answered it), or null. */
    pending: () => pending,
    /** The caller's answer to an ask: { id, text?, calls?: [{ name, arguments }], result?, ok? }. False when there is no such ask. */
    answer(a) {
      const w = waiting.get(a?.id)
      if (!w) return false
      stats.answerChars += JSON.stringify(a).length
      w.resolve(a)
      return true
    },
    /** Cancels whatever is out (the run was stopped, or the caller went away: then `why` says so and the run says it too). */
    cancel(why = '') {
      for (const w of [...waiting.values()])
        w.reject(why ? new Error(why) : Object.assign(new Error('aborted'), { name: 'AbortError' }))
    },

    /** Stands in for requestTurn: the caller's model writes. */
    async turn(st, _provider, messages, tools, toolChoice = null, label = 'The chat model') {
      const kind = kindOf(label, toolChoice, tools)
      const offered = toolChoice ? tools.filter((t) => t.function.name === toolChoice.function?.name) : tools
      const t0 = Date.now()
      const got = await ask(
        kind,
        {
          instruction: INSTRUCTION[kind] || INSTRUCTION.reply,
          ...compactAsk(messages),
          ...(st.shots?.length ? { images: st.shots.splice(0).slice(-3) } : {}), // what the steps showed (a screenshot): the client's model looks at it
          ...(history ? earlierOf(messages) : {}), // a chat of the person's goes on over turns: the listener has not seen the earlier ones
          ...(offered.length
            ? {
                tools:
                  offered.length > 12
                    ? [...own.keys(), '(any tool of the daemon)']
                    : offered.map((t) => t.function.name),
              }
            : {}), // names only: the caller has their definitions (the daemon's own tool list, and the tools it gave)
          ...(toolChoice ? { must: toolChoice.function?.name } : {}),
        },
        st.signal,
      )
      st.times?.push({ kind: 'model', ms: Date.now() - t0 })
      return { res: streamOf({ text: got.text || '', calls: got.calls || [] }), tools }
    },

    /** Text the caller writes for the summary of a long chat, a tool that writes (llm_write): a system line and the material. */
    async words(st, kind, system, text) {
      const got = await ask(kind, { instruction: clip(system, 600), request: clip(text, 2400) }, st.signal)
      return String(got.text || '')
    },

    /** A tool the caller owns: the call is handed back, and its result is what comes back from the caller's next call. [ok, words]. */
    async call(st, call) {
      stats.calls++
      const got = await ask('call', { tool: call.name, arguments: call.args || '{}' }, st.signal)
      return [got.ok !== false, String(got.result ?? got.text ?? '')]
    },
  }
}
