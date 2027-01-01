// A chat run inside the browser: the person's words go to their own model provider (an OpenAI-compatible address) and the answer streams back as
// the same events the server's run engine emitted, so the page draws it exactly as it draws any run. The chat is saved as the same markdown file
// (chats/<id>.md). With the Zod daemon paired, the model can also use tools (the person's Chrome, files, a shell, routines): each call shows as a step,
// and anything that changes something asks first, as Settings > You and the agent say.
import { fromMarkdown, toMarkdown } from '../../../shared/chat-markdown.js'
import { isDefaultTitle, titleFromPrompt } from '../../../shared/text/chat-title.js'
import { isRoutineTool, openAiTools, ROUTINE_TOOLS } from './agent-tools.js'
import { createAgents } from './agents.js'
import { parseArgs } from './arg-gaps.js'
import { budgetOf } from './budget.js'
import { callerNote, callerTitle, ownedOf } from './caller-tools.js'
import { createWords, SUMMARISE } from './chat-words.js'
import { compressMessages, estimateTokens, selectContext, windowFor } from './compress.js'
import { createDecider } from './decide.js'
import { createGate } from './gate.js'
import { createHarness, secs } from './harness.js'
import { createLibrary } from './library.js'
import { finishedNote, headline } from './notifications.js'
import { createPlans } from './plans.js'

import { chatPrompt } from './prompts.js'
import { decisionOf, providerOf, stepBy } from './provider.js'
import { createRequester } from './requester.js'
import { folderMeta, scopeCall } from './scope.js'
import { readTurn, whyFailed } from './stream.js'
import { thinking } from './thought-keep.js'
import { emptyHelp, ROLE_KEEPS, SUB_BLOCKED, withExtensionHelp } from './tool-sets.js'
import { zodHooks } from './zod-hooks.js'
import { createZodTools, isZodTool, libraryTools, ZOD_TOOLS } from './zod-tools.js'

const MAX_STEPS = 12
const RESULT_KEEP = 12000
const NO_DECIDER = 'no decision model linked, so the chat model chooses the step: Settings › Models'

const clock = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
const rid = (p) => `${p}${Date.now()}${Math.random().toString(36).slice(2, 6)}`
const clip = (s, n) =>
  String(s).length > n ? `${String(s).slice(0, n)}\n[cut: ${String(s).length - n} more characters]` : String(s)

export function createChatRunner({
  files,
  getSettings,
  getKey,
  emit,
  fetchImpl = (url, init = undefined) => fetch(url, init),
  agent = null,
  retryMs = 1500,
  notes = null,
  listener = null, // a client that is listening answers the model's part of the person's chats (hub-host/listener.js)
}) {
  const zodTool = createZodTools({ files, status: agent?.status })
  const { wordsFor, llmWrite } = createWords({ fetchImpl })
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
  const pending = new Map() // confirmation id -> { resolve, runId, timer }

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

  function bubble(mid, model = '') {
    return {
      mid,
      ...(model ? { model } : {}),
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
    // nobody answered: it counts as a no after two minutes (the card says so), or the run would wait for ever and every message after it would queue behind it
    return new Promise((resolve) =>
      pending.set(id, {
        resolve,
        runId,
        timer: setTimeout(() => answer(id, false), globalThis.__zodApprovalMs ?? 120000),
      }),
    )
  }
  function answer(id, ok, choice = '') {
    const p = pending.get(id)
    if (!p) return false
    pending.delete(id)
    clearTimeout(p.timer)
    emit(p.runId, { kind: 'confirm_resolved', runId: p.runId, id, ok: !!ok, choice })
    notes?.op({ op: 'dismiss', id: `ask-${id}` }).catch(() => {})
    p.resolve(!!ok)
    return true
  }

  const { gate } = createGate({ approve, show: (...a) => harness.showDecision(...a) })

  /** A picture a tool returned (a screenshot) is kept as a file of the hub and shown in the step by its address (the window draws it as a thumbnail that opens full size); a client that writes the words is shown it too. */
  async function keepShot(ctx, id, extra) {
    if (typeof extra.image !== 'string' || !extra.image.startsWith('data:')) return extra
    const name = `shot-${id}`.replace(/[^\w-]/g, '')
    await files.write(`shots/${name}.txt`, extra.image)
    if (extra.image.length < 4_000_000) ctx.shots?.push(extra.image)
    return { ...extra, image: { url: `/api/shots/${name}`, name: 'screenshot' } }
  }

  /** One tool call: shown as a step, asked about when it changes something, run, and its result handed back as words for the model. */
  async function useTool(ctx, call) {
    const { runId, mid } = ctx
    const args = parseArgs(call.args)
    const id = call.id || rid('t')
    const shown =
      args.env && typeof args.env === 'object'
        ? { ...args, env: Object.fromEntries(Object.keys(args.env).map((k) => [k, '•••'])) }
        : args // a connector's secrets are never shown or kept
    const row = { id, name: call.name, status: 'running', args: shown, startedAt: Date.now(), at: ctx.text.length }
    row.by = stepBy(ctx.models, ctx.provider) // which models made this call: kept apart from the args, which the person reads and the journal keeps
    ctx.start()
    emit(runId, { kind: 'tool_start', runId, mid, run: { ...row } })
    const end = async (ok, said, extra = {}) => {
      extra = await keepShot(ctx, id, extra)
      /** @type {Record<string, any>} */
      const patch = {
        status: ok ? 'success' : 'error',
        result: clip(said, 400),
        durationMs: Date.now() - row.startedAt,
        ...(said.length > 400 ? { detail: clip(said, RESULT_KEEP) } : {}),
        ...extra,
      }
      emit(runId, { kind: 'tool_end', runId, mid, rid: id, patch })
      ctx.toolRuns.push({
        ...row,
        status: patch.status,
        result: patch.result,
        ...(patch.image ? { image: patch.image } : {}),
      })
      void journal(
        runId,
        `${patch.status === 'success' ? 'ok' : 'failed'} ${call.name} ${clip(JSON.stringify(shown), 100)} -> ${clip(said.replace(/\s+/g, ' '), 120)}`,
      )
      return ok ? clip(said, RESULT_KEEP) : `Error: ${clip(said, RESULT_KEEP)}`
    }
    const owned = ctx.writer?.owns(call.name) // a tool the caller runs itself: the caller's own client asks its own person, nothing here changes
    const blocked = owned ? '' : await gate(ctx, call, args)
    if (blocked) return end(false, blocked)
    try {
      if (owned) return end(...(await ctx.writer.call(ctx, call)))
      if (isZodTool(call.name)) {
        const [ok, words] = await zodTool(
          call.name,
          args,
          zodHooks({
            ctx,
            runId,
            mid,
            agent,
            agents,
            library,
            llmWrite,
            approve,
            emit,
            approved: !!ctx.approved?.has(id),
          }),
        )
        return end(ok, words)
      }
      if (isRoutineTool(call.name)) return end(...(await agent.routineTool(call.name, args)))
      const scoped = scopeCall(call.name, args, ctx.settings.workFolder)
      if (scoped.error) return end(false, scoped.error)
      const r = await agent.link.call(call.name, scoped.args, ctx.caller?.session) // a third party's step is on that client's own record in the daemon
      return end(
        r.ok,
        emptyHelp(call.name, r) || withExtensionHelp(call.name, r) || (r.image ? '(a picture was taken)' : '(done)'),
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
  /** What the page shows in this chat that is not in the history (settings, notifications, update cards and what was pressed): the person sees it, so questions about it are about it. */
  const screenNote = (ui) =>
    typeof ui === 'string' && ui.trim()
      ? `\n\nOn the person's screen in this chat, besides the messages below, newest last. Cards are drawn by Zod, not by you, and "this", "it", "that" or "the last version" may mean them. The text after "It shows:" is what a card lists: answer from it first, plainly and at once (count, compare and pick from it yourself), and ask the person only when it truly lacks what is needed. Where a card says what you can do, do it with that tool instead of telling the person to. Never ask "which project" when a card answers it:\n${ui.slice(0, 3000)}`
      : ''
  const historyOf = (run) =>
    run.messages
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && String(m.text || '').trim() && !m.error)
      .map((m) => ({ role: m.role, content: String(m.text) }))

  async function execute(runId, prompt, extra, ctl) {
    const began = Date.now()
    const run = await load(runId, prompt)
    if (extra?.caller) run.title = callerTitle(extra.caller, prompt) // the chat file of a third party's run says whose it is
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

    const writer = extra?.writer || (extra?.sub ? null : listener?.writerFor(runId)) // the words come from a listening client, else from the configured model
    if (!ready && !writer) {
      await say(
        runId,
        run,
        `No model is linked${model ? ': there is no key for it' : ''}. [Link one in Settings › Models](#zod-search=in%3Amodel) (a free OpenRouter key works, or any OpenAI-compatible address such as Ollama or LM Studio) and send this again.`,
      )
      return finish(runId, run)
    }

    // what the message points at with @: skills and files become text for the model, an agent becomes the role this turn is answered in
    const caller = extra?.caller || null // a third party's run (hub-host/steps.js): nothing of the person's is read into it
    const mentioned = caller
      ? { context: '', persona: '', only: null }
      : await library.expand(prompt, settings.workFolder)
    const persona = caller ? '' : extra?.persona || mentioned.persona
    const tools = [...(await toolsFor(settings, extra?.only ?? mentioned.only)), ...ownedOf(extra?.writer)]
    const decider = tools.length ? deciderFor(settings) : null
    const st = newState(runId, ctl, settings)
    st.tools = tools
    if (caller) st.caller = caller
    if (writer) st.writer = writer // its words come from the caller's or the listener's model (hub-host/writer.js)
    st.provider = { base, model, key }
    if (typeof extra?.ui === 'string' && extra.ui.trim()) st.screen = extra.ui // what the person sees in the chat: the decision model reads it too
    const talk = historyOf(run)
    if (mentioned.context && talk.at(-1)?.role === 'user')
      talk.at(-1).content = `${talk.at(-1).content}\n\n${mentioned.context}`
    const messages = await contextFor(
      st,
      [{ role: 'system', content: systemFor(settings, decider, persona) + screenNote(extra?.ui) }, ...talk],
      decider,
    )
    await respond(st, run, st.provider, messages, tools, decider)
    // what the model actually received: the window's memory line needs this after every reply, not just after a compaction
    const used = estimateTokens(messages, tools),
      window = st.window || 128000
    run.context = used
    emit(runId, { kind: 'usage', runId, used, window })
    totalRow(st, began)
    if (caller)
      run.messages.push({
        mid: rid('a'),
        role: 'assistant',
        text: callerNote(caller, st),
        time: clock(),
        senderId: 'assistant',
        senderName: 'Zod',
      }) // what Zod did for the client, in one paragraph: in the chat file, not in the reply the client gets
    const done = extra?.sub || extra?.caller ? null : finishedNote(run, prompt, runId)
    if (done) await notes?.add(done).catch(() => {})
    return finish(runId, run)
  }

  /**
   * What the chat model is given: the decision model first sets aside the earlier exchanges this request does not need, and what is still too long is
   * summarised (now, and between steps when tool results pile up).
   */
  async function contextFor(st, all, decider) {
    const window = Number(st.settings.contextWindow) || (st.writer ? 32000 : await windowFor(st.provider, fetchImpl))
    st.window = window
    const summarize = (text) => wordsFor(st, 'summarise', SUMMARISE, text)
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

  /** The model's turn of a run: its reply (with the steps it took) goes into the chat; a failure is said in words. */
  async function respond(st, run, provider, messages, tools, decider = null) {
    try {
      if (decider) await converseDecided(st, provider, messages, tools, decider)
      else await converse(st, provider, messages, tools)
      if (!st.text.trim() && !st.toolRuns.length) throw new Error('the model returned an empty answer')
      if (!st.text.trim()) afterTools(st) // it worked but said nothing: say what the last step came to, not an empty reply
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
      shots: [], // the pictures tools returned since the last ask to a client that writes the words (screenshots)
      times: [], // every model request: { kind: 'decision' | 'model', ms }
      start() {
        if (st.started) return
        st.started = true
        emit(runId, { kind: 'msg_start', runId, msg: bubble(st.mid, st.writer?.label) })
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
    model: st.writer?.label || model,
    ...(st.toolRuns.length ? { toolRuns: st.toolRuns } : {}),
    ...(st.thought ? { thought: st.thought } : {}),
    ...(st.planList ? { plan: st.planList } : {}), // the checklist of the reply stays with it
  })
  /** Ask, stream the answer, run the tools it asks for, and go round again until it answers in words (at most MAX_STEPS times). Returns the tools still on offer. */
  async function converse(st, provider, messages, tools, why = NO_DECIDER, budget = budgetOf(st.settings), from = 0) {
    let offer = tools
    for (let n = 0; n < MAX_STEPS; n++) {
      const step = from + n // continues the step count of the loop it takes over from
      const over = budget.over(st, step)
      if (over) return stopped(st, `the limit of ${over}`, offer)
      const turnReq = await requestTurn(st, provider, messages, offer)
      offer = turnReq.tools
      const turn = await streamTurn(st, turnReq.res, n > 0)
      if (!turn.calls.length) break
      const calls = turn.calls.map((c, i) => ({ ...c, id: c.id || `call_${step}_${i}` }))
      harness.showDecision(st, `Chose ${calls.map((c) => c.name).join(', ')} (${why})`)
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
      if (n === MAX_STEPS - 1) stopped(st, 'several steps')
    }
    return offer
  }

  /** One streamed turn into the reply; a later one is set off from the text before it. The loop stops with `stopped` at a limit. */
  function streamTurn(st, res, later) {
    let first = true
    const sep = later && st.text && !/\s$/.test(st.text) ? '\n\n' : ''
    return readTurn(res, {
      onText: (t) => {
        st.start()
        const out = first ? sep + t : t
        first = false
        st.text += out
        emit(st.runId, { kind: 'token', runId: st.runId, mid: st.mid, text: out })
      },
      onThink: (t) => thinking(st, emit, t),
    })
  }

  /** A reply with steps but no words (the model stopped after its last tool): the last step's result, plainly. */
  function afterTools(st) {
    const last = st.toolRuns.at(-1)
    const out = `${last.status === 'success' ? 'Done' : 'That did not work'}: ${String(last.result || last.name).slice(0, 300)}`
    st.start()
    st.text += out
    emit(st.runId, { kind: 'token', runId: st.runId, mid: st.mid, text: out })
  }

  function stopped(st, what, offer) {
    const note = `\n\n(I stopped at ${what}. Tell me to go on if you want me to continue.)`
    st.start()
    st.text += note
    emit(st.runId, { kind: 'token', runId: st.runId, mid: st.mid, text: note })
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
      extract: settings.decisionExtract,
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

  const plans = createPlans({ files, getSettings })
  const provided = createRequester({ fetchImpl, retryMs, show: (...a) => harness.showDecision(...a) })
  const requestTurn = (st, ...a) => (st.writer ? st.writer.turn(st, ...a) : provided(st, ...a))
  const harness = createHarness({
    requestTurn,
    useTool,
    converse,
    journalOf,
    emit,
    rid,
    plans,
  })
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
    /** The measured size of the prompt and the tool list, for GET /flow/llm/window: what every message carries besides the chat. */
    async fixedSize(settings = {}) {
      const prompt = estimateTokens([{ role: 'system', content: systemFor(settings, deciderFor(settings)) }])
      const tools = estimateTokens([], await toolsFor(settings))
      return { prompt, tools }
    },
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
