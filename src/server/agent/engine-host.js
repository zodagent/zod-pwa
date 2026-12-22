// ── The native engine, wired into Zod ───────────────────────────────────────────────────────────────────────────────
// The seam every chat runs through: runAgent(args) answers one chat message, streaming into the chat through the painter, with every call
// gated by tool-authority.js. Underneath is src/engine: the journal (state/journal/<chat>.jsonl), the loop, the model client, the task
// runtime (terminal, process, provider) and the decision policy — the decision model decides, the engine runs it (src/zod/CONTRACT.md).

import { renameSync } from 'node:fs'
import { setBusyProbe } from '../../engine/busy.js'
import { compressJournal } from '../../engine/compress.js'
import { experienceWriter } from '../../engine/experience.js'
import { openJournal } from '../../engine/journal.js'
import { runLoop } from '../../engine/loop.js'
import { infer } from '../../engine/model.js'
import { recover } from '../../engine/recover.js'
import { createTasks } from '../../engine/tasks.js'
import { governTools } from '../capability/declared.js'
import { metaTools } from '../capability/meta-tools.js'
import { getRun, updateRun } from '../chat/chat-files.js'
import { wrapEmitWithPersistence } from '../chat/chat-persist.js'
import { expandRefs } from '../chat/refs.js'
import { dataFolder, statePath } from '../core/data-root.js'
import { readText, withLock, writeAtomic } from '../core/files.js'
import { effectiveSettings } from '../core/folder-settings.js'
import { createLogger } from '../core/logger.js'
import { activeText } from '../core/routine-folders.js'
import { appSettings } from '../core/settings.js'
import { onToolsChange, startParts } from '../hub/host.js'
import { AgentUnavailable, CORE, lazy, PREAMBLE, panelNote, withAttachments } from './agent-parts.js'
import { agentScope } from './browser-agents.js'
import { pushChats } from './chat-push.js'
import { linkConversation } from './conversation-map.js'
import { activity, coreTools, reachPreamble, summarize, TOOL_LABEL } from './core-tools.js'
import { decisionParts } from './decision-host.js'
import { paintDecision } from './decision-say.js'
import { earlierChat } from './earlier-chat.js'
import { chain as fallbackChain, nextAfter, pauseForRetry, sayModelError, startAt } from './fallback.js'
import { createPainter } from './paint.js'
import { ProcessTask } from './process-task.js'
import { PROGRAM_FIRST_PROMPT, runRules } from './prompt-rules.js'
import { agentConfig, cachedWindow, completionTokens, tokensField, writerConfig } from './provider.js'
import { ProviderTask } from './provider-task.js'
import { forgetRunAuthority, persistRunAuthority, storedRunAuthorities, trustedRunAuthority } from './run-authority.js'
import { fenceOf, stillToShow, uiFrom } from './show-tool.js'
import { TerminalTask } from './terminal-task.js'
import { createToolGate } from './tool-authority.js'
import { registerAppTools } from './tool-policy.js'
import { folderOf } from './workspace.js'

export { AgentUnavailable }

// What the writer is told when it only writes words, notes or plain arguments: who it is, where it works, the run's rules. Not the whole manual.
const leanSystem = (instructions) =>
  [
    'You are Zod, an assistant that works on this computer for one person, through tools and routines. Be direct and accurate; say what the steps returned.',
    'Zod itself can: show and change its own screens and settings (wallpapers, colour themes, notifications, folders, backup, updates, connectors, routines), work in Chrome, use files, the terminal and the web, and keep routines. When asked what you can do, say that, not a list of coding skills.',
    folderOf() ? `Working folder: ${folderOf()}.` : '',
    String(instructions || ''),
  ]
    .filter(Boolean)
    .join('\n')

// a backup or a restore waits for runs and commands to finish
setBusyProbe(() => E().live.size > 0 || E().aborts.size > 0)

const log = createLogger('Engine')

// Every other path in the codebase is derived from dataFolder() on each use; the engine builds its path-bound state once, and a test points
// ZOD_DATA_DIR at a throwaway folder per file. So the state is rebuilt whenever the folder changes — what a restart does — and an install,
// whose folder never changes, builds it exactly once as before. The run-time parts (a run in flight) are rebuilt with it: the folder can
// only change between runs, never under one.
const perFolder = (make) => {
  let folder = null
  let value = null
  return () => {
    const now = dataFolder()
    if (value && folder !== now) value.unsub?.() // the old folder's tool-change subscription must not write into a discarded state
    if (!value || folder !== now) {
      folder = now
      value = make()
    }
    return value
  }
}

const E = perFolder(() => ({
  journal: openJournal(statePath('journal')),
  experience: experienceWriter(statePath('experience')),
  aborts: new Set(), // controllers of the runs in flight: a stop aborts them
  opened: false,
  live: new Map(), // conversation id -> how to ask the person (the tool gate reads it)
  connectors: null,
  toolOwner: new Set(),
  tools: null, // name -> tool, built once and again when a connector's tools change
  unsub: null,
}))

export const setAgentHub = (h) => {
  E().hub = h
}
let fetchImpl // tests set one so no network is touched
export const __useFetch = (fn) => {
  fetchImpl = fn || undefined
}

// ── numbers: tools and the run-authority record know a run by a whole number ──
const NEXT = () => statePath('journal', '.next')
function newConversationId() {
  return withLock(
    'journal-next',
    () => {
      const n = (Number(readText(NEXT())) || 0) + 1
      writeAtomic(NEXT(), `${n}\n`)
      return n
    },
    'numbering a conversation',
  )
}
function conversationIdOf(run) {
  const open = E()
    .journal.read(run)
    .find((e) => e.kind === 'open')
  if (open) return open.convId
  const convId = newConversationId()
  E().journal.append(run, { kind: 'open', convId, run })
  linkConversation(run, convId)
  return convId
}

// ── the tools: Zod's own, the connectors', and the two that reach the rest ──
async function toolsOf() {
  const st = E()
  if (st.tools) return st.tools
  await startParts()
  const { connectorHooks } = await import('../connectors/server.js')
  st.connectors = connectorHooks
  const build = () => {
    const map = new Map()
    const add = (t) => map.set(t.name, t)
    // the browser tools are known to the engine (a tab or an element is chosen among what is listed); settings and the gate still decide whether they run
    for (const t of lazy({ name: 'zod-core', tools: coreTools() }, { browser: true }).tools) add(t)
    for (const t of governTools(metaTools())) add(t)
    try {
      const made = governTools(connectorHooks.agent() || [])
      st.toolOwner = new Set(made.map((t) => t.name))
      registerAppTools('connectors', made)
      for (const t of made) add(t)
    } catch (e) {
      log.warn("the connectors' agent tools failed to load", { error: String(e?.message || e) })
    }
    st.tools = map
  }
  build()
  st.unsub?.()
  st.unsub = onToolsChange(() => build())
  return st.tools
}

const META = new Set(['capability_find', 'capability_do'])
const offered = (tools, agentTools) =>
  [...tools.values()].filter((t) =>
    agentTools?.length ? agentTools.includes(t.name) : CORE.has(t.name) || META.has(t.name),
  )

const pluginCall = (hookName, toolName, ...args) => {
  const st = E()
  if (!st.toolOwner.has(toolName)) return ''
  const fn = st.connectors?.[hookName]
  try {
    return typeof fn === 'function' ? fn(toolName, ...args) : ''
  } catch {
    return ''
  }
}

function tellChat(convId, message) {
  const run = E()
    .journal.runs()
    .map((r) => r.run)
    .find((r) => E().journal.read(r)[0]?.convId === convId)
  if (!run) return
  try {
    updateRun(run, (r) => {
      r.messages.push({
        role: 'assistant',
        text: message,
        senderId: 'assistant',
        senderName: 'Zod',
        mid: `notice-${Date.now()}`,
      })
    })
  } catch (e) {
    log.warn('could not post a notice', { error: String(e?.message || e) })
  }
}

export const isDamagedState = (e) => /unresolvable path|storage error|corrupt/i.test(String(e?.message || e))
export function forgetConversation(runId) {
  // the journal is kept (renamed), never deleted; the chat then starts a fresh one and revives from its own messages
  try {
    renameSync(E().journal.file(runId), `${E().journal.file(runId)}.damaged-${Date.now()}`)
  } catch {
    /* nothing saved */
  }
}
export const runIdOf = (convId) => E().live.get(convId)?.runId || ''
// What the task code (terminal, process, provider) asks of "the harness": commit/scan/create tasks, wait, abort, and a conversation to hang them on
const taskHarness = perFolder(() => {
  const tasks = createTasks({
    dir: statePath('journal', 'tasks'),
    definitions: [TerminalTask, ProcessTask, ProviderTask],
  })
  const conversations = new Map()
  const conversationOf = (id) => {
    if (!conversations.has(id)) conversations.set(id, { id, commit: (fn) => tasks.commit(fn), abort: async () => {} })
    return conversations.get(id)
  }
  return {
    ...tasks,
    resume() {},
    async createConversation() {
      return conversationOf(newConversationId())
    },
    async conversation(id) {
      return conversationOf(Number(id))
    },
  }
})

// ── a run the last process left unfinished is picked up again ──
// recover() has already closed out what was cut off (an interrupted answer for every call that did not finish). A run whose authority record
// survived goes on: it is claimed in the hub (the windows see it being answered, Stop reaches it) and writes into the bubble the restart cut
// off. Its tools run with the record's authority and nobody to ask: what needs a person is refused unless Auto mode is on.
const interruptedMid = (runId) => {
  try {
    const msgs = getRun(runId)?.messages || []
    return msgs.findLast((x) => x?.role === 'assistant' && x.error?.message === 'Interrupted')?.mid || null
  } catch {
    return null
  }
}
const FRESH_MS = 6 * 3600 * 1000
async function resumeInterrupted(recovered) {
  const { journal } = E()
  const hub = E().hub
  const records = new Map(storedRunAuthorities().map((r) => [r.runId, r]))
  for (const { run } of recovered) {
    const record = records.get(run)
    const age = Date.now() - (journal.read(run).at(-1)?.t || 0)
    if (!record || !hub?.resumeActive || age > FRESH_MS) {
      journal.append(run, { kind: 'final', status: 'interrupted' })
      if (record) forgetRunAuthority(record.conversationId)
      continue
    }
    const ctrl = { stopped: false }
    const release = hub.resumeActive(run, ctrl)
    if (release === null) continue // a run of this chat is already registered and paints its own events
    const emit = wrapEmitWithPersistence(run, (event) => hub.broadcastChat?.({ type: 'chat', runId: run, event }))
    const settings = effectiveSettings()
    void runAgent({
      req: { runId: run, prompt: '', settings, authority: record.authority, resumed: { mid: interruptedMid(run) } },
      emit,
      ctrl,
    })
      .catch((e) => log.warn('resuming a run failed', { run, error: String(e?.message || e).slice(0, 200) }))
      .finally(() => {
        try {
          hub.broadcastChat?.({ type: 'chat', runId: run, event: { kind: 'done', runId: run } })
        } catch {
          /* no window watching */
        }
        release?.()
        pushChats(hub)
      })
  }
}

const taskApi = () => {
  const h = taskHarness()
  return {
    commit: h.commit,
    getTask: h.getTask,
    waitForTask: h.waitForTask,
    abortTask: h.abortTask,
    createTask: (def, input, options) => h.commit((tx) => tx.createTask(def, input, options)),
  }
}
export async function getAgent() {
  await toolsOf()
  const st = E()
  if (!st.opened) {
    st.opened = true
    const recovered = recover(st.journal)
    if (recovered.length) log.info('unfinished runs closed out', { runs: recovered.length })
    await resumeInterrupted(recovered)
    const stopped = await taskHarness().settleAfterRestart()
    if (stopped) log.info('commands cut off by the last stop were ended', { tasks: stopped })
  }
  return { harness: taskHarness(), registry: null }
}
export const closeAgent = async () => {
  for (const ac of E().aborts) {
    ac.shutdown = true // the process is stopping: this run's authority record stays, so the next start can pick it up
    ac.abort()
  }
  E().aborts.clear()
  E().live.clear()
  E().opened = false // the next getAgent is a restart: unfinished runs are closed out and picked up again
}

const textOfContent = (c) =>
  typeof c === 'string'
    ? c
    : Array.isArray(c)
      ? c
          .filter((b) => b.type === 'text')
          .map((b) => b.text)
          .join('')
      : ''
const asUserContent = (body) =>
  Array.isArray(body)
    ? body.map((b) =>
        b.type === 'image' ? { type: 'image_url', image_url: { url: `data:${b.mimeType};base64,${b.data}` } } : b,
      )
    : body

const summarizer = (cfg, signal) => async (transcript) =>
  (
    await infer({
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      model: cfg.model,
      messages: [
        {
          role: 'system',
          content:
            'Keep decisions, file paths, names, errors and what is still to do; drop the rest. Answer with the summary only.',
        },
        { role: 'user', content: transcript },
      ],
      signal,
      fetchImpl,
      maxTokensField: tokensField(cfg.baseUrl),
    })
  ).text

export async function compactAgent(runId) {
  const { journal } = E()
  const cfg = agentConfig(appSettings())
  if (!journal.read(runId).length) return { ok: false, reason: 'this chat has no agent conversation yet' }
  try {
    const did = await compressJournal({ journal, run: runId, summarize: summarizer(cfg) })
    return { ok: true, result: did ? 'compressed' : null }
  } catch (e) {
    return { ok: false, reason: String(e?.message || e).slice(0, 300) }
  }
}

// a backup model is used when the primary fails before anything reached the person (same rule as harness.js)
export async function runAgent(args) {
  const st = args.req.settings || {}
  if (args.__fb === undefined && Array.isArray(st.llmFallbacks) && st.llmFallbacks.length) {
    const at = startAt(st)
    args =
      at > 0
        ? { ...args, __fb: at, req: { ...args.req, settings: fallbackChain(st)[at].settings } }
        : { ...args, __fb: 0 }
  }
  try {
    return await runOnce(args)
  } catch (e) {
    if (e instanceof AgentUnavailable && args.__fb !== undefined) {
      const root = args.__root || st
      const next = nextAfter(root, args.__fb, e.message)
      if (next)
        return runAgent({ ...args, __fb: next.index, __root: root, req: { ...args.req, settings: next.settings } })
    }
    if (e instanceof AgentUnavailable && (await pauseForRetry(e.message, args.__retry || 0)))
      return runAgent({ ...args, __retry: (args.__retry || 0) + 1 }) // a busy or rate-limited provider usually answers a few seconds later
    const addr = agentConfig(args.req.settings || {}).baseUrl
    if (
      /max_completion_tokens/.test(String(e?.message)) &&
      /max_tokens/.test(String(e?.message)) &&
      !completionTokens.has(addr)
    ) {
      completionTokens.add(addr)
      return runOnce(args)
    }
    throw e
  }
}

async function runOnce({ req, emit, ctrl, hostCall, onSubmission }) {
  const { runId, prompt = '' } = req
  const authority = trustedRunAuthority(req.authority)
  if (!authority) throw new Error('this run has no server-issued authority')
  const settings = req.settings || {}
  const cfg = agentConfig(settings)
  const tools = await toolsOf()
  const { journal, live } = E()
  const unattended = !authority.attended
  const planMode = !!settings.planMode && !unattended
  const agentTools = authority.tools || null
  const instructions =
    [runRules({ ...authority, planMode: !!settings.planMode && authority.attended }), authority.instructions]
      .filter(Boolean)
      .join('\n\n') || null
  const convId = conversationIdOf(runId)
  const fresh = !journal.read(runId).some((e) => e.kind === 'message')
  const resumed = req.resumed || null
  const paint = createPainter({ runId, emit, model: cfg.model, convId, mid: resumed?.mid || null })
  const ac = new AbortController()
  E().aborts.add(ac)
  if (ctrl) ctrl.abort = () => ac.abort()
  persistRunAuthority(convId, runId, authority, { agentTools, planMode })
  live.set(convId, {
    runId,
    source: authority.source,
    program: authority.program,
    yolo: !!settings.yolo && authority.attended,
    planMode,
    readOnly: authority.readOnly,
    unattended,
    agentTools,
    ask: async (text) =>
      authority.attended && hostCall ? !!(await hostCall('confirm', { text, mid: paint.open() })) : false,
  })

  let outcome = 'completed'
  try {
    const system = [PREAMBLE(), reachPreamble(), String(instructions || ''), PROGRAM_FIRST_PROMPT, activeText()]
      .filter(Boolean)
      .join('\n\n')
    if (!resumed) {
      const refs = await expandRefs(String(prompt)).catch(() => '')
      const asked = [String(prompt), refs].filter(Boolean).join('\n\n')
      const files = Array.isArray(req.files) ? req.files.filter((f) => f?.id).slice(0, 20) : []
      const withFiles = files.length
        ? `${asked}\n\n[Attached files - read them with file_read]\n${files.map((f) => `- ${String(f.name).slice(0, 120)} (id ${f.id}, ${f.type || 'file'}${f.sizeText ? `, ${f.sizeText}` : ''})`).join('\n')}`
        : asked
      const around = `[Today is ${new Date().toISOString().slice(0, 10)}.]\n\n${typeof req.context === 'string' && req.context.trim() ? `${req.context.trim().slice(0, 20000)}\n\n` : ''}`
      const content = unattended
        ? `[Unattended ${authority.source} run - nobody is watching, and nothing that needs a person's approval can be done. Report what you did, what you found, and what you could not do, in a few lines with no preamble.]\n${around}${withFiles}`
        : (settings.planMode
            ? '[Plan mode is ON: do not change or run anything. Read and search as much as you need, then give a numbered plan: what you would change, in which files, how you would check it, and what could go wrong. End by asking the person to approve it.]\n'
            : '') +
          panelNote(runId, settings) +
          around +
          withFiles
      const body = await withAttachments(fresh ? earlierChat(runId, prompt) + content : content, files, cfg)
      journal.append(runId, { kind: 'message', message: { role: 'user', content: asUserContent(body) } })
      try {
        onSubmission?.({ id: `${runId}:${journal.read(runId).at(-1).seq}` })
      } catch {
        /* recording an invocation must not stop the run */
      }
      emit({
        kind: 'payload',
        runId,
        payload: {
          at: new Date().toISOString(),
          model: cfg.model,
          address: cfg.baseUrl || '',
          system: system.slice(0, 30000),
          message: textOfContent(asUserContent(body)).slice(0, 30000),
          tools: offered(tools, agentTools).map((t) => t.name),
          files: files.length,
          earlierChat: !!fresh,
          planMode,
          unattended,
        },
      })
    }
    let lastUsed = 0
    const shownUi = [] // components the run's tools built, for the chat
    const parts = decisionParts({
      settings,
      cfg,
      decideOnly: settings.decideOnly === true,
      writer: settings.decideOnly === true ? { ready: false } : await writerConfig(cfg, settings, { fetchImpl }),
      lean: leanSystem(instructions),
      tools,
      system,
      paint,
      fetchImpl,
      journal,
      runId,
      signal: ac.signal,
      maxTokensField: tokensField(cfg.baseUrl),
      onEscalate: (e) => E().experience({ run: runId, escalation: e }),
      onApi: (a) => E().experience({ run: runId, decisionApi: a }),
    })
    const { policy } = parts
    const t0s = new Map()
    const events = {
      toolStart: (id, name, args) => {
        t0s.set(id, Date.now())
        paint.toolStart(
          id,
          TOOL_LABEL[name] || name,
          { tool: name, ...args },
          pluginCall('activity', name, args || {}) || activity(name, args || {}, TOOL_LABEL[name]),
        )
      },
      toolEnd: (id, name, ok, out, ms, content) => {
        if (ok) shownUi.push(...uiFrom(name, out)) // a component a tool built (zod_ui) or a screen it showed (zod.app.show) goes in the chat after the reply
        const gist = String(pluginCall('summarize', name, out, !ok) || summarize(name, out, !ok))
          .replace(/<\/?harness>\s*/g, '')
          .replace(/\[error\]\s*/i, '')
          .trim()
        paint.toolEnd(id, ok, gist, ms, out.slice(0, 6000), content)
        paint.log({
          t: 'action',
          tool: name,
          name: TOOL_LABEL[name] || name,
          ok,
          note: '',
          via: 'agent',
          ms,
          answer: gist,
          detail: out.slice(0, 6000),
        })
      },
      // each decision of the decision model is a row of the reply's steps: what it chose, how sure, how long it took
      decision: (d) => paintDecision(paint, d),
      usage: (u) => {
        const used = (u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0) + (u.output || 0)
        if (used <= 0) return
        lastUsed = used
        emit({ kind: 'usage', runId, used, usage: u })
        try {
          updateRun(runId, (r) => {
            r.context = used
          })
        } catch {}
      },
    }
    const gate = createToolGate({ live, pluginCall, tellChat })
    const window = cachedWindow(parts.writer) || Number(appSettings().llmContextWindow) || 128000
    const objective =
      String(prompt) ||
      textOfContent(
        journal
          .read(runId)
          .findLast((e) => e.kind === 'message' && e.message.role === 'user' && typeof e.message.content === 'string')
          ?.message.content,
      )
    const loop = (extra = {}) =>
      runLoop({
        run: runId,
        journal,
        policy,
        tools,
        ops: parts.ops,
        shortlist: parts.shortlist,
        validateArgs: parts.validateArgs,
        routines: parts.routines,
        picks: parts.picks,
        context: () => ({ tokens: lastUsed, window }),
        gate,
        events,
        signal: ac.signal,
        mode: { ...authority, planMode, yolo: live.get(convId).yolo },
        objective,
        conversationId: convId,
        taskApi: taskApi(),
        experience: E().experience,
        ...extra,
      })

    const done = await agentScope.run(runId, loop) // this chat is one agent: its browser commands get a window and a current tab of their own
    if (done.aborted) return
    if (done.status === 'done' || done.status === 'needs_person') {
      // a component the decision model composed (a form for what is needed from the person, or a view of their data) goes after the words, as a block the chat draws
      const block = [done.ui, ...shownUi]
        .filter((u) => stillToShow(u, done.text))
        .map(fenceOf)
        .join('')
      const said = `${String(done.text || '').trim()}${block}`.trim()
      if (!paint.chatText) {
        if (!said && !paint.toolCount) throw new AgentUnavailable('the model returned an empty answer')
        paint.token(said || 'Done.')
      }
    } else if (!paint.msgText) {
      paint.token(`${paint.chatText ? '\n\n' : ''}${done.text || 'I could not finish this.'}`)
    }
  } catch (e) {
    outcome = 'failed'
    if (ac.signal.aborted) outcome = 'cancelled'
    else if (e instanceof AgentUnavailable) throw e
    else if (!paint.chatText && !paint.toolCount) throw new AgentUnavailable(String(e?.message || e))
    else if (!paint.msgText)
      paint.token(`${paint.chatText ? '\n\n' : ''}I could not finish this: ${sayModelError(e?.message || e)}.`)
    if (outcome === 'failed' && !(e instanceof AgentUnavailable)) outcome = 'completed'
  } finally {
    E().aborts.delete(ac)
    live.delete(convId)
    if (outcome !== 'failed' && !ac.shutdown) forgetRunAuthority(convId)
    paint.close()
  }
}
