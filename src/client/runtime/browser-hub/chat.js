// A chat run inside the browser: the person's words go to their own model provider (an OpenAI-compatible address) and the answer streams back as
// the same events the server's run engine emitted, so the page draws it exactly as it draws any run. The chat is saved as the same markdown file
// (chats/<id>.md). With the Zod daemon paired, the model can also use tools (the person's Chrome, files, a shell, routines): each call shows as a step,
// and anything that changes something asks first, as Settings > You and the agent say.
import { fromMarkdown, toMarkdown } from '../../../shared/chat-markdown.js'
import { isDefaultTitle, titleFromPrompt } from '../../../shared/text/chat-title.js'
import { describeCall, isRoutineTool, openAiTools, permissionFor, ROUTINE_TOOLS, riskOf } from './agent-tools.js'
import { compressMessages } from './compress.js'
import { createDecider } from './decide.js'
import { decisionOf, providerOf } from './provider.js'
import { createZodTools, isZodTool, ZOD_TOOLS } from './zod-tools.js'

const SYSTEM =
  "You are Zod, a helpful assistant running in the person's web browser. You answer in plain words. You have no tools unless they are listed with this request: without them you cannot open files, run commands, use the browser or run routines, and if asked for those you say they need the Zod daemon on their computer and give this link: [Install the Zod daemon](https://www.zodagent.com/resources/download). Once installed they pair it in Settings."
const SYSTEM_TOOLS =
  "\n\nYou can use tools through the Zod daemon on the person's own computer: their Chrome (browser_*), their files (fs_*), a shell (shell_*) and routines (routine_*). Look before you act: call browser_snapshot before clicking or typing in a page, and list a folder before writing into it. Say in a few words what you are about to do. If a browser tool says Chrome is not connected, tell the person to install the Zod Chrome extension: [Install the extension](https://www.zodagent.com/resources/download). The person is asked before anything that changes something. If a tool fails, say so plainly and try another way or ask."
const SYSTEM_MEMORY =
  '\n\nYou can keep short notes between chats (memory_remember) and look them up (memory_recall); use them for what the person asks you to remember, and look before answering anything about their preferences. chats_search looks through earlier chats.'
const SYSTEM_PLAN =
  '\n\nThe person is in Plan mode: do not act. Describe, step by step, what you would do and what you would need.'
const MAX_STEPS = 12
const RESULT_KEEP = 12000

const clock = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const rid = (p) => `${p}${Date.now()}${Math.random().toString(36).slice(2, 6)}`
const clip = (s, n) =>
  String(s).length > n ? `${String(s).slice(0, n)}\n[cut: ${String(s).length - n} more characters]` : String(s)

const EXT_LINK = 'https://www.zodagent.com/resources/download'
/** A browser tool that failed because Chrome is not connected: its words, plus what to tell the person (the model passes it on). */
function withExtensionHelp(name, r) {
  if (!name.startsWith('browser_') || r.ok || !/not connected/i.test(r.text || '')) return r.text
  return `${r.text}\nTell the person to install the Zod Chrome extension and keep Chrome open: [Install the extension](${EXT_LINK}).`
}

/** What the person is told when the model did not answer (the server's wording). */
function whyFailed(e, base) {
  const m = String(e?.message || e || '')
  if (e?.name === 'AbortError') return 'it was stopped'
  if (/Failed to fetch|NetworkError|Load failed/i.test(m))
    return `the provider could not be reached from this browser (is ${base || 'its address'} up, and does it allow requests from web pages?)`
  const status = m.match(/^HTTP (\d{3})/)
  if (status?.[1] === '401' || status?.[1] === '403') return 'the provider refused the key'
  if (status?.[1] === '404') return 'the provider does not know that model or address'
  if (status?.[1] === '429') return 'the provider is rate limited'
  return m.replace(/^HTTP \d{3}:?\s*/, '').slice(0, 160) || 'an unknown error'
}

/** One "data: {...}" line of a stream as an object, or null for anything else (a comment, [DONE], broken JSON). A provider's own error is thrown. */
function parseLine(line) {
  if (!line.startsWith('data:')) return null
  const data = line.slice(5).trim()
  if (!data || data === '[DONE]') return null
  try {
    const j = JSON.parse(data)
    if (j.error) throw new Error(String(j.error.message || j.error))
    return j
  } catch (e) {
    if (e instanceof SyntaxError) return null
    throw e
  }
}

/** The pieces of a tool call arrive in parts (its name, then its arguments, a bit at a time): put them together by their place. */
function addToolParts(calls, parts) {
  for (const tc of parts) {
    const i = tc.index ?? 0
    if (!calls[i]) calls[i] = { id: '', name: '', args: '' }
    if (tc.id) calls[i].id = tc.id
    if (tc.function?.name) calls[i].name += tc.function.name
    if (tc.function?.arguments) calls[i].args += tc.function.arguments
  }
}

/** Reads one streamed completion: text and thinking go to the handlers as they arrive; returns the whole text and any tool calls. */
async function readTurn(res, { onText, onThink }) {
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  let text = ''
  const calls = []
  const take = (line) => {
    const d = parseLine(line)?.choices?.[0]?.delta
    if (!d) return
    const think = d.reasoning || d.reasoning_content
    if (think) onThink(String(think))
    if (d.content) {
      text += d.content
      onText(d.content)
    }
    addToolParts(calls, d.tool_calls || [])
  }
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let i = buf.indexOf('\n')
    while (i >= 0) {
      take(buf.slice(0, i).trim())
      buf = buf.slice(i + 1)
      i = buf.indexOf('\n')
    }
  }
  take(buf.trim())
  return { text, calls: calls.filter((c) => c?.name) }
}

export function createChatRunner({
  files,
  getSettings,
  getKey,
  emit,
  fetchImpl = (url, init = undefined) => fetch(url, init),
  agent = null,
}) {
  const zodTool = createZodTools({ files, status: agent?.status })
  /** One line per step in journal/<chat>.md, so a later turn (and the decision model) knows what was already tried. */
  const journal = async (runId, line) => {
    const path = `journal/${runId}.md`
    const old = (await files.read(path)) || ''
    await files.write(path, `${old}${new Date().toISOString().slice(0, 19)} ${line}\n`.slice(-20000))
  }
  const journalOf = async (runId) =>
    ((await files.read(`journal/${runId}.md`)) || '')
      .split('\n')
      .filter(Boolean)
      .slice(-6)
      .map((l) => ({ gist: l.slice(20) }))
  const active = new Map() // runId -> AbortController
  const pending = new Map() // confirmation id -> { resolve, runId }

  async function load(runId, prompt) {
    const text = await files.read(`chats/${runId}.md`)
    let run = null
    try {
      run = text ? fromMarkdown(text) : null
    } catch {
      run = null
    }
    run ||= { id: runId, title: '', type: 'direct', messages: [], createdAt: Date.now() }
    run.id = run.id || runId
    if (!run.messages.some((x) => x.role === 'user') && isDefaultTitle(run.title)) run.title = titleFromPrompt(prompt)
    return run
  }
  const save = (run) => {
    run.updatedAt = Date.now()
    return files.write(`chats/${run.id}.md`, toMarkdown(run))
  }

  function bubble(mid) {
    return {
      mid,
      role: 'assistant',
      text: '',
      time: clock(),
      streaming: true,
      toolRuns: [],
      senderId: 'assistant',
      senderName: 'Zod',
    }
  }

  async function say(runId, run, text) {
    const mid = rid('a')
    emit(runId, { kind: 'msg_start', runId, msg: bubble(mid) })
    emit(runId, { kind: 'token', runId, mid, text })
    emit(runId, { kind: 'msg_end', runId, mid })
    run.messages.push({ mid, role: 'assistant', text, time: clock(), senderId: 'assistant', senderName: 'Zod' })
  }

  /** Asks the person and waits for Allow or Deny (POST /api/confirm). */
  function approve(runId, mid, text) {
    const id = rid('c')
    emit(runId, { kind: 'confirm', runId, mid, id, text })
    return new Promise((resolve) => pending.set(id, { resolve, runId }))
  }
  function answer(id, ok, choice = '') {
    const p = pending.get(id)
    if (!p) return false
    pending.delete(id)
    emit(p.runId, { kind: 'confirm_resolved', runId: p.runId, id, ok: !!ok, choice })
    p.resolve(!!ok)
    return true
  }

  /** Whether a call may go ahead: '' to go on, or the reason it may not (blocked in Settings, or the person said no). */
  async function gate({ runId, mid, settings, signal }, call, args) {
    const risk = call.name === 'routine_list' ? 'safe' : isRoutineTool(call.name) ? 'change' : riskOf(call.name, args)
    const perm = permissionFor(risk, settings)
    if (perm === 'deny') return 'this kind of action is blocked in Settings > You and the agent'
    if (perm === 'ask' && !(await approve(runId, mid, `Allow ${describeCall(call.name, args)}?`))) {
      return signal.aborted ? 'the run was stopped' : 'the person did not allow it'
    }
    return ''
  }

  /** One tool call: shown as a step, asked about when it changes something, run, and its result handed back as words for the model. */
  async function useTool(ctx, call) {
    const { runId, mid } = ctx
    let args = {}
    try {
      args = JSON.parse(call.args || '{}') || {}
    } catch {}
    const id = call.id || rid('t')
    const row = { id, name: call.name, status: 'running', args, startedAt: Date.now(), at: ctx.text.length }
    ctx.start()
    emit(runId, { kind: 'tool_start', runId, mid, run: { ...row } })
    const end = (ok, said, extra = {}) => {
      const patch = {
        status: ok ? 'success' : 'error',
        result: clip(said, 400),
        durationMs: Date.now() - row.startedAt,
        ...(said.length > 400 ? { detail: clip(said, RESULT_KEEP) } : {}),
        ...extra,
      }
      emit(runId, { kind: 'tool_end', runId, mid, rid: id, patch })
      ctx.toolRuns.push({ id, name: call.name, status: patch.status, args, result: patch.result, at: row.at })
      void journal(
        runId,
        `${patch.status === 'success' ? 'ok' : 'failed'} ${call.name} ${clip(JSON.stringify(args), 100)} -> ${clip(said.replace(/\s+/g, ' '), 120)}`,
      )
      return ok ? clip(said, RESULT_KEEP) : `Error: ${said}`
    }
    const blocked = await gate(ctx, call, args)
    if (blocked) return end(false, blocked)
    try {
      if (isZodTool(call.name)) {
        const [ok, words] = await zodTool(call.name, args)
        return end(ok, words)
      }
      if (isRoutineTool(call.name)) return end(...(await agent.routineTool(call.name, args)))
      const r = await agent.link.call(call.name, args)
      return end(
        r.ok,
        withExtensionHelp(call.name, r) || (r.image ? '(a picture was taken)' : '(done)'),
        r.image ? { image: r.image } : {},
      )
    } catch (e) {
      return end(false, String(e?.message || e))
    }
  }

  /** The daemon's tools plus the routine ones, when it is paired and the person is not in Plan mode. */
  async function toolsFor(settings) {
    if (settings.planMode) return []
    if (!agent?.link.paired()) return ZOD_TOOLS
    const mcp = await agent.link.tools()
    return mcp.length ? [...openAiTools(mcp), ...ROUTINE_TOOLS, ...ZOD_TOOLS] : ZOD_TOOLS
  }
  const systemFor = (settings, tools) =>
    SYSTEM +
    SYSTEM_MEMORY +
    (agent?.link.paired() && tools.length > ZOD_TOOLS.length ? SYSTEM_TOOLS : '') +
    (settings.planMode && agent?.link.paired() ? SYSTEM_PLAN : '')
  const historyOf = (run) =>
    run.messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && String(m.text || '').trim() && !m.error)
      .map((m) => ({ role: m.role, content: String(m.text) }))

  async function execute(runId, prompt, extra, ctl) {
    const run = await load(runId, prompt)
    const settings = { ...getSettings(), ...(extra?.model ? { llmModel: extra.model } : {}) }
    const { base, model, key, ready } = providerOf(settings, getKey('llmApiKey'))
    const userMsg = {
      mid: rid('u'),
      role: 'user',
      text: String(prompt),
      time: clock(),
      senderId: 'human',
      senderName: 'You',
    }
    emit(runId, { kind: 'user_msg', runId, msg: userMsg })
    run.messages.push(userMsg)
    await save(run)

    if (!ready) {
      await say(
        runId,
        run,
        `No model is linked${model ? ': there is no key for it' : ''}. [Link one in Settings › Model provider](#zod-search=in%3Amodel) (a free OpenRouter key works, or any OpenAI-compatible address such as Ollama or LM Studio) and send this again.`,
      )
      return finish(runId, run)
    }

    const tools = await toolsFor(settings)
    const system = { role: 'system', content: systemFor(settings, tools) }
    const messages = await compressMessages({
      messages: [system, ...historyOf(run)],
      window: Number(settings.contextWindow) || undefined,
      summarize: (text) => summarise({ base, model, key }, text, ctl.signal),
    })
    const decider = tools.length ? deciderFor(settings) : null
    await respond(newState(runId, ctl, settings), run, { base, model, key }, messages, tools, decider)
    return finish(runId, run)
  }

  /** One plain, non-streamed answer from the chat model: the summary of the older part of a long chat. */
  async function summarise({ base, model, key }, text, signal) {
    const res = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          {
            role: 'system',
            content:
              'Summarise this earlier part of a chat in under 300 words: what the person wants, what was decided, what was done (tools used and what they returned), and anything still open. Plain sentences, no preamble.',
          },
          { role: 'user', content: text },
        ],
      }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json())?.choices?.[0]?.message?.content || ''
  }

  /** The model's turn of a run: its reply (with the steps it took) goes into the chat; a failure is said in words. */
  async function respond(st, run, provider, messages, tools, decider = null) {
    try {
      if (decider) await converseDecided(st, provider, messages, tools, decider)
      else await converse(st, provider, messages, tools)
      if (!st.text.trim() && !st.toolRuns.length) throw new Error('the model returned an empty answer')
      st.start()
      emit(st.runId, { kind: 'msg_end', runId: st.runId, mid: st.mid })
      run.messages.push(replyOf(st, provider.model))
    } catch (e) {
      if (st.started) emit(st.runId, { kind: 'msg_end', runId: st.runId, mid: st.mid })
      if (st.text.trim() || st.toolRuns.length) run.messages.push(replyOf(st, provider.model))
      if (e?.name !== 'AbortError')
        await say(
          st.runId,
          run,
          `The model did not answer: ${whyFailed(e, provider.base)}. Send it again in a moment, or pick another model in the box under the message.`,
        )
    }
  }

  /** What one run builds up as the model talks: the reply's text and id, whether its bubble is open, the steps taken. */
  function newState(runId, ctl, settings) {
    const st = {
      runId,
      mid: rid('a'),
      settings,
      signal: ctl.signal,
      text: '',
      started: false,
      toolRuns: [],
      start() {
        if (st.started) return
        st.started = true
        emit(runId, { kind: 'msg_start', runId, msg: bubble(st.mid) })
      },
    }
    return st
  }
  const replyOf = (st, model) => ({
    mid: st.mid,
    role: 'assistant',
    text: st.text,
    time: clock(),
    senderId: 'assistant',
    senderName: 'Zod',
    model,
    ...(st.toolRuns.length ? { toolRuns: st.toolRuns } : {}),
  })

  /** One request to the provider; a model that will not take tools is asked again without them. Returns { res, tools }. */
  async function requestTurn(st, { base, model, key }, messages, tools, toolChoice = null) {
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
    return { res, tools: used }
  }

  /** Ask, stream the answer, run the tools it asks for, and go round again until it answers in words (at most MAX_STEPS times). Returns the tools still on offer. */
  async function converse(st, provider, messages, tools) {
    let offer = tools
    for (let step = 0; step < MAX_STEPS; step++) {
      const turnReq = await requestTurn(st, provider, messages, offer)
      offer = turnReq.tools
      const sep = st.text && !/\s$/.test(st.text) && step > 0 ? '\n\n' : ''
      let first = true
      const turn = await readTurn(turnReq.res, {
        onText: (t) => {
          st.start()
          const out = first ? sep + t : t
          first = false
          st.text += out
          emit(st.runId, { kind: 'token', runId: st.runId, mid: st.mid, text: out })
        },
        onThink: (t) => {
          st.start()
          emit(st.runId, { kind: 'thinking', runId: st.runId, mid: st.mid, text: t })
        },
      })
      if (!turn.calls.length) break
      const calls = turn.calls.map((c, i) => ({ ...c, id: c.id || `call_${step}_${i}` }))
      messages.push({
        role: 'assistant',
        content: turn.text || null,
        tool_calls: calls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: c.args || '{}' },
        })),
      })
      for (const c of calls) {
        messages.push({ role: 'tool', tool_call_id: c.id, content: await useTool(st, c) })
        if (st.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
      }
      if (step === MAX_STEPS - 1) {
        const note = '\n\n(I stopped after several steps. Tell me to go on if you want me to continue.)'
        st.text += note
        emit(st.runId, { kind: 'token', runId: st.runId, mid: st.mid, text: note })
      }
    }
    return offer
  }

  /** The decision model of Settings (or the linked one, when it is on the Decisions API), ready to decide steps; null when none is set. */
  function deciderFor(settings) {
    const d = decisionOf(settings, getKey)
    if (!d?.ready || !settings.decisionModel) return null
    return createDecider({ baseUrl: d.base, model: d.model, apiKey: d.key, fetchImpl })
  }

  /** The chat model writes words: the reply streams into the bubble (`brief` says what the decision model wants said). */
  async function speak(st, provider, messages, brief) {
    const ask = brief ? [...messages, { role: 'system', content: brief }] : messages
    const { res } = await requestTurn(st, provider, ask, [])
    let first = true
    await readTurn(res, {
      onText: (t) => {
        st.start()
        const out = first && st.text && !/\s$/.test(st.text) ? `\n\n${t}` : t
        first = false
        st.text += out
        emit(st.runId, { kind: 'token', runId: st.runId, mid: st.mid, text: out })
      },
      onThink: (t) => {
        st.start()
        emit(st.runId, { kind: 'thinking', runId: st.runId, mid: st.mid, text: t })
      },
    })
  }

  /** The arguments of a tool the decision model chose, written by the chat model (it is made to call exactly that tool). */
  async function writeArgs(st, provider, messages, tool) {
    const forced = { type: 'function', function: { name: tool.function.name } }
    const { res } = await requestTurn(st, provider, messages, [tool], forced)
    const turn = await readTurn(res, { onText: () => {}, onThink: () => {} })
    try {
      return JSON.parse(turn.calls.find((c) => c.name === tool.function.name)?.args || '{}') || {}
    } catch {
      return {}
    }
  }

  /**
   * The decision harness: each cycle the decision model chooses the step (a tool, an answer, ask the person) and judges done / stuck / needs the person
   * (decide.js); the chat model only writes words and any arguments the decision model could not read off the request. Approvals are the same gate.
   * Without a usable decision the run goes on as a plain tool-calling conversation.
   */
  async function converseDecided(st, provider, messages, tools, decider) {
    const objective = String([...messages].reverse().find((m) => m.role === 'user')?.content || '')
    const history = await journalOf(st.runId) // what earlier turns of this chat already did
    const before = history.length
    let last = null
    for (let step = 0; step < MAX_STEPS; step++) {
      const d = await decideStep(st, decider, { objective, history, last, did: history.length > before }, tools)
      if (!d) return converse(st, provider, messages, tools)
      if (d.op !== 'call') return speak(st, provider, messages, withEvidence(d.brief, history.slice(before)))
      const tool = tools.find((t) => t.function.name === d.name)
      const args = d.args || (await writeArgs(st, provider, messages, tool))
      const calls = [{ name: d.name, args }, ...(d.also || []).map((name) => ({ name, args: {} }))].map((c, i) => ({
        id: `call_${step}_${i}`,
        name: c.name,
        args: JSON.stringify(c.args),
      }))
      last = await runCalls(st, messages, calls, history)
    }
    return speak(st, provider, messages, 'Say what was done and what is left; the person can tell you to go on.')
  }

  /** Whether a tool only looks and needs no arguments, so it may run beside another. */
  const readsOnly = (tools) => (name) => {
    const t = tools.find((x) => x.function.name === name)
    return !!t && riskOf(name) === 'safe' && !(t.function.parameters?.required || []).length
  }

  /** What the steps of this turn returned, to put under the brief of a report: the claim "done" comes with its evidence. */
  const withEvidence = (brief, steps) =>
    steps.length
      ? `${brief}\nWhat the steps returned (cite it, do not invent more):\n${steps.map((h) => `- ${h.gist}`).join('\n')}`
      : brief

  /** One cycle's tool calls, side by side (the looking ones need no approval): they are answered together in the transcript. Returns the last result. */
  async function runCalls(st, messages, calls, history) {
    messages.push({
      role: 'assistant',
      content: null,
      tool_calls: calls.map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: c.args } })),
    })
    const outs = await Promise.all(calls.map((c) => useTool(st, c)))
    let last = null
    calls.forEach((c, i) => {
      messages.push({ role: 'tool', tool_call_id: c.id, content: outs[i] })
      const ok = !outs[i].startsWith('Error: ')
      history.push({
        gist: `${c.name} ${clip(c.args, 80)} -> ${ok ? 'ok' : 'failed'}: ${clip(outs[i].replace(/\s+/g, ' '), 100)}`,
      })
      last = { ok, text: clip(outs[i], 300) }
    })
    if (st.signal.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' })
    return last
  }

  /** The decision model's choice for this cycle (null when it gave none); the same step four times in a row is reported instead of run again. */
  async function decideStep(st, decider, state, tools) {
    let d = null
    try {
      d = await decider.decide(state, tools, st.signal, readsOnly(tools))
    } catch (e) {
      if (st.signal.aborted) throw e
    }
    const h = state.history
    const repeated = h.length >= 4 && h.slice(-4).every((x) => x.gist === h.at(-1).gist)
    if (repeated && d?.op === 'call')
      return { op: 'answer', brief: 'The same step succeeded several times. Say what it returned and what is left.' }
    return d
  }

  async function finish(runId, run) {
    await save(run)
    emit(runId, { kind: 'done', runId })
  }

  return {
    running: () => [...active.keys()],
    answer,
    stop(runId) {
      active.get(runId)?.abort()
      for (const [id, p] of pending) if (p.runId === runId) answer(id, false)
      return active.has(runId)
    },
    /** Starts the run and returns at once; the events say how it goes. */
    start(runId, prompt, extra = {}) {
      if (active.has(runId)) return { ok: false, error: 'this chat is already answering' }
      const ctl = new AbortController()
      active.set(runId, ctl)
      emit(runId, { kind: 'run_state', runId, active: true })
      execute(runId, prompt, extra, ctl)
        .catch((e) => emit(runId, { kind: 'error', runId, text: String(e?.message || e) }))
        .finally(() => {
          active.delete(runId)
          emit(runId, { kind: 'run_state', runId, active: false })
        })
      return { ok: true }
    },
  }
}
