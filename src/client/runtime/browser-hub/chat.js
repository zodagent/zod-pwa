// A chat run inside the browser: the person's words go to their own model provider (an OpenAI-compatible address) and the answer streams back as
// the same events the server's run engine emitted, so the page draws it exactly as it draws any run. The chat is saved as the same markdown file
// (chats/<id>.md). With the Zod daemon paired, the model can also use tools (the person's Chrome, files, a shell, routines): each call shows as a step,
// and anything that changes something asks first, as Settings > You and the agent say.
import { fromMarkdown, toMarkdown } from '../../../shared/chat-markdown.js'
import { isDefaultTitle, titleFromPrompt } from '../../../shared/text/chat-title.js'
import { describeCall, isRoutineTool, openAiTools, permissionFor, ROUTINE_TOOLS, riskOf } from './agent-tools.js'
import { createAgents } from './agents.js'
import { compressMessages, selectContext, windowFor } from './compress.js'
import { createDecider, ruleFlag } from './decide.js'
import { createHarness, secs } from './harness.js'
import { createLibrary } from './library.js'
import { finishedNote, headline } from './notifications.js'
import { chatPrompt } from './prompts.js'
import { decisionOf, providerOf } from './provider.js'
import { createRequester } from './requester.js'
import { folderMeta, scopeCall } from './scope.js'
import { readTurn, whyFailed } from './stream.js'
import { createZodTools, isZodTool, libraryTools, ZOD_TOOLS } from './zod-tools.js'

const MAX_STEPS = 12
const ROLE_KEEPS = new Set(['zod_status', 'memory_recall', 'chats_search', 'tools_search', 'llm_write', 'skill_use'])
const SUB_BLOCKED = new Set(['agent_spawn', 'zod_set', 'memory_remember', 'memory_forget'])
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

export function createChatRunner({
  files,
  getSettings,
  getKey,
  emit,
  fetchImpl = (url, init = undefined) => fetch(url, init),
  agent = null,
  retryMs = 1500,
  notes = null,
}) {
  const zodTool = createZodTools({ files, status: agent?.status })
  const noLink = { paired: () => false, call: async () => ({ ok: false, text: 'no daemon' }) }
  const library = createLibrary({ files, link: agent?.link || noLink, getSettings })
  const agents = createAgents({
    files,
    running: (id) => active.has(id),
    start: (id, prompt, extra) => startRun(id, prompt, { sub: true, ...extra }),
  })
  /** One line per step in journal/<chat>.md, so a later turn (and the decision model) knows what was already tried. Writes to one chat queue up, so parallel steps lose no line. */
  const queue = new Map()
  const journal = (runId, line) => {
    const next = (queue.get(runId) || Promise.resolve()).then(async () => {
      const path = `journal/${runId}.md`
      const old = (await files.read(path)) || ''
      await files.write(
        path,
        `${old}${new Date().toISOString().slice(0, 19)} ${String(line).replace(/\s*\n\s*/g, ' ')}\n`.slice(-20000),
      )
    })
    queue.set(
      runId,
      next.catch(() => {}),
    )
    return next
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
    notes
      ?.add({
        id: `ask-${id}`,
        kind: 'approval',
        tone: 'warn',
        title: headline(text),
        body: String(text),
        runId,
        sessionId: runId,
      })
      .catch(() => {})
    return new Promise((resolve) => pending.set(id, { resolve, runId }))
  }
  function answer(id, ok, choice = '') {
    const p = pending.get(id)
    if (!p) return false
    pending.delete(id)
    emit(p.runId, { kind: 'confirm_resolved', runId: p.runId, id, ok: !!ok, choice })
    notes?.op({ op: 'dismiss', id: `ask-${id}` }).catch(() => {})
    p.resolve(!!ok)
    return true
  }

  /** Why the decision model doubts a change ('' when it is clearly fine): used in Auto mode, where nobody else looks at it. */
  async function doubt(st, call, args) {
    const t0 = Date.now()
    const g = await st.decider.gate(
      { name: call.name, args },
      st.gateState || { objective: '', history: [] },
      st.signal,
    )
    const ms = Date.now() - t0
    st.times.push({ kind: 'decision', ms })
    const said = g.verdict === 'ask' ? `asks you (${g.why})` : 'fine to run without asking'
    harness.showDecision(st, [`${call.name}: ${said}`, g.scores, secs(ms)].filter(Boolean).join(' · '), true, ms, {
      verb: 'Checked',
    })
    return g.verdict === 'ask' ? g.why : ''
  }

  /**
   * Whether a call may go ahead: '' to go on, or the reason it may not (blocked in Settings, or the person said no). A call that touches secrets or can destroy
   * data always asks (rules, before any model). In Auto mode the decision model judges each change first and sends a doubtful one to the person.
   */
  async function gate(st, call, args) {
    const [perm, warn] = await permission(st, call, args)
    if (perm === 'deny') return warn || 'this kind of action is blocked in Settings > Chat and agent'
    if (
      perm === 'ask' &&
      !(await approve(st.runId, st.mid, `Allow ${describeCall(call.name, args)}?${warn ? ` (${warn})` : ''}`))
    )
      return st.signal.aborted ? 'the run was stopped' : 'the person did not allow it'
    return ''
  }

  /** [allow | ask | deny, what to warn the person about]. */
  async function permission(st, call, args) {
    const flagged = ruleFlag(call.name, args)
    let risk = call.name === 'routine_list' ? 'safe' : isRoutineTool(call.name) ? 'change' : riskOf(call.name, args)
    if (flagged && risk === 'safe') risk = 'change'
    if (st.settings.subAgent && risk === 'change')
      return ['deny', 'a background agent only looks: say what you would change instead']
    const perm = permissionFor(risk, st.settings)
    if (perm !== 'allow') return [perm, flagged]
    if (st.settings.yolo) return ['allow', ''] // runs on its own: no rule and no second check asks (they ask in Ask mode)
    if (flagged) return ['ask', flagged]
    const warn = risk === 'change' && st.decider ? await doubt(st, call, args) : ''
    return warn ? ['ask', warn] : ['allow', '']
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
        const [ok, words] = await zodTool(call.name, args, {
          st: ctx,
          tools: ctx.tools,
          setSettings: agent?.setSettings,
          ui: (action, params) => emit(runId, { kind: 'ui_command', runId, action, params }),
          write: ({ style }) => llmWrite(ctx, style),
          spawn: ({ task }) => agents.spawn({ task }, ctx.settings),
          agents: async () => [true, JSON.stringify(await agents.list())],
          agentResult: ({ id }) => agents.result({ id }),
          skill: ({ skill }) => library.skill(skill),
          runAgent: async ({ agent: name, task }) => {
            const a = await library.agentOf(name)
            return a
              ? agents.spawn({ task, persona: a.body, only: a.tools }, ctx.settings)
              : [false, `no agent called "${name}"`]
          },
        })
        return end(ok, words)
      }
      if (isRoutineTool(call.name)) return end(...(await agent.routineTool(call.name, args)))
      const scoped = scopeCall(call.name, args, ctx.settings.workFolder)
      if (scoped.error) return end(false, scoped.error)
      const r = await agent.link.call(call.name, scoped.args)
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
  async function toolsFor(settings, only = null) {
    if (settings.planMode) return []
    const own = settings.subAgent ? ZOD_TOOLS.filter((t) => !SUB_BLOCKED.has(t.function.name)) : ZOD_TOOLS // a background agent only looks
    const mine = libraryTools(await library.skills(), settings.subAgent ? [] : await library.agents()) // skill_use and agent_run, with the person's own choices
    const base = [...own, ...mine]
    let tools = base
    if (agent?.link.paired()) {
      const mcp = await agent.link.tools()
      if (mcp.length) tools = [...openAiTools(mcp), ...(settings.subAgent ? [] : ROUTINE_TOOLS), ...base]
    }
    // an agent role (mentioned, or started) works with only the tools its file lists, plus Zod's own reading tools
    return only ? tools.filter((t) => only.includes(t.function.name) || ROLE_KEEPS.has(t.function.name)) : tools
  }
  const systemFor = (settings, harness, persona = '') =>
    chatPrompt({
      harness: !!harness,
      paired: !!agent?.link.paired(),
      planMode: settings.planMode,
      subAgent: settings.subAgent,
      folder: settings.workFolder,
    }) + (persona ? `\n\nYour role in this chat:\n${persona}` : '')
  const historyOf = (run) =>
    run.messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && String(m.text || '').trim() && !m.error)
      .map((m) => ({ role: m.role, content: String(m.text) }))

  async function execute(runId, prompt, extra, ctl) {
    const began = Date.now()
    const run = await load(runId, prompt)
    if (extra?.folder && !extra.sub) Object.assign(run, folderMeta(extra.folder)) // the chat file records its folder: it stays there in any window
    const settings = {
      ...getSettings(),
      ...(extra?.model ? { llmModel: extra.model } : {}),
      ...(extra && 'folder' in extra ? { workFolder: String(extra.folder || '') } : {}), // the folder this chat works in, sent with each message
      ...(extra?.sub ? { subAgent: true, yolo: false, planMode: false } : {}),
    }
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
        `No model is linked${model ? ': there is no key for it' : ''}. [Link one in Settings › Models](#zod-search=in%3Amodel) (a free OpenRouter key works, or any OpenAI-compatible address such as Ollama or LM Studio) and send this again.`,
      )
      return finish(runId, run)
    }

    // what the message points at with @: skills and files become text for the model, an agent becomes the role this turn is answered in
    const mentioned = await library.expand(prompt, settings.workFolder)
    const persona = extra?.persona || mentioned.persona
    const tools = await toolsFor(settings, extra?.only ?? mentioned.only)
    const decider = tools.length ? deciderFor(settings) : null
    const st = newState(runId, ctl, settings)
    st.tools = tools
    st.provider = { base, model, key }
    const talk = historyOf(run)
    if (mentioned.context && talk.at(-1)?.role === 'user')
      talk.at(-1).content = `${talk.at(-1).content}\n\n${mentioned.context}`
    const messages = await contextFor(
      st,
      [{ role: 'system', content: systemFor(settings, decider, persona) }, ...talk],
      decider,
    )
    st.messages = messages
    await respond(st, run, st.provider, messages, tools, decider)
    totalRow(st, began)
    const done = extra?.sub ? null : finishedNote(run, prompt, runId)
    if (done) await notes?.add(done).catch(() => {})
    return finish(runId, run)
  }

  /**
   * What the chat model is given: the decision model first sets aside the earlier exchanges this request does not need, and what is still too long is
   * summarised (now, and between steps when tool results pile up).
   */
  async function contextFor(st, all, decider) {
    const window = Number(st.settings.contextWindow) || (await windowFor(st.provider, fetchImpl))
    const summarize = (text) => summarise(st.provider, text, st.signal)
    let messages = all
    if (decider) {
      const objective = String([...messages].reverse().find((m) => m.role === 'user')?.content || '')
      const t0 = Date.now()
      const picked = await selectContext({
        messages,
        objective,
        window,
        relevance: (o, items) => decider.relevance(o, items, st.signal),
      })
      messages = picked.messages
      if (picked.probs) {
        const ms = Date.now() - t0
        st.times.push({ kind: 'decision', ms })
        const kept = picked.asked - picked.probs.filter((p) => p !== null && p < 0.4).length
        const scores = picked.probs.map((p) => (p === null ? '?' : `${Math.round(p * 100)}%`)).join(' ')
        harness.showDecision(
          st,
          `Earlier chat: kept ${kept} of ${picked.asked} exchanges${picked.dropped > picked.asked - kept ? ' (older ones set aside)' : ''} · needed ${scores} · ${secs(ms)}`,
          true,
          ms,
          { verb: 'Chose context' },
        )
      }
    }
    st.compact = async (ms) => {
      const out = await compressMessages({ messages: ms, window, summarize })
      if (out !== ms) ms.splice(0, ms.length, ...out)
    }
    messages = await compressMessages({ messages, window, summarize })
    st.messages = messages
    return messages
  }

  /** One plain, non-streamed answer from the chat model. */
  async function askModel({ base, model, key }, system, text, signal) {
    const res = await fetchImpl(`${base}/chat/completions`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({
        model,
        stream: false,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: text },
        ],
      }),
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return (await res.json())?.choices?.[0]?.message?.content || ''
  }
  const SUMMARISE =
    'Summarise this earlier part of a chat in under 300 words: what the person wants, what was decided, what was done (tools used and what they returned), and anything still open. Plain sentences, no preamble.'
  const summarise = (provider, text, signal) => askModel(provider, SUMMARISE, text, signal)

  const STYLES = {
    answer: "Answer the person's latest request in full, using what the steps returned.",
    summarise: 'Summarise what the steps returned for the request, in a few lines.',
    draft: 'Write the draft the request asks for.',
    explain: 'Explain what the steps returned for the request, in plain words.',
    translate: 'Translate what the request asks to be translated; keep names and numbers.',
  }
  /** The chat model as a tool: text written from the request and what the steps returned, handed back as the tool's result. */
  async function llmWrite(st, style) {
    const request = [...st.messages].reverse().find((m) => m.role === 'user')?.content || ''
    const material = st.messages
      .filter((m) => m.role === 'tool')
      .slice(-4)
      .map((m) => m.content)
      .join('\n---\n')
      .slice(0, 8000)
    try {
      const text = await askModel(
        st.provider,
        STYLES[style] || STYLES.answer,
        `Request:\n${request}\n\nWhat the steps returned:\n${material || '(nothing yet)'}`,
        st.signal,
      )
      return [!!text.trim(), text.trim() || 'the model wrote nothing']
    } catch (e) {
      return [false, `the model could not write it: ${String(e?.message || e).slice(0, 120)}`]
    }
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
      times: [], // every model request: { kind: 'decision' | 'model', ms }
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
      harness.showDecision(
        st,
        `Chose ${calls.map((c) => c.name).join(', ')} (no decision model linked, so the chat model chooses the step: Settings › Models)`,
      )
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
    if (!d?.ready || !(settings.decisionModel || d.isDefault)) return null
    return createDecider({
      baseUrl: d.base,
      model: d.model,
      apiKey: d.key,
      fetchImpl,
      thresholds: settings.decisionThresholds,
    })
  }

  /** The whole turn's time and where it went, when more than one request was made. */
  function totalRow(st, began) {
    if (st.times.length < 2) return
    const part = (kind) => st.times.filter((t) => t.kind === kind)
    const sum = (l) => l.reduce((a, t) => a + t.ms, 0)
    const [d, m] = [part('decision'), part('model')]
    const said = [
      d.length ? `${d.length} decision${d.length > 1 ? 's' : ''} ${secs(sum(d))}` : '',
      m.length ? `${m.length} chat model request${m.length > 1 ? 's' : ''} ${secs(sum(m))}` : '',
    ].filter(Boolean)
    harness.showDecision(
      st,
      `The whole reply took ${secs(Date.now() - began)}: ${said.join(', ')}, the rest tools and waiting`,
    )
  }

  async function finish(runId, run) {
    await save(run)
    emit(runId, { kind: 'done', runId })
  }

  const requestTurn = createRequester({ fetchImpl, retryMs, onDone: (...a) => harness.showDecision(...a) })
  const harness = createHarness({ requestTurn, useTool, converse, journalOf, emit, rid })
  const { converseDecided } = harness

  return {
    running: () => [...active.keys()],
    answer,
    stop(runId) {
      active.get(runId)?.abort()
      for (const [id, p] of pending) if (p.runId === runId) answer(id, false)
      return active.has(runId)
    },
    start: startRun,
    /** The background agents: [{ id, task, state }]. */
    agents: () => agents.list(),
  }

  /** Starts the run and returns at once; the events say how it goes. */
  function startRun(runId, prompt, extra = {}) {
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
  }
}
