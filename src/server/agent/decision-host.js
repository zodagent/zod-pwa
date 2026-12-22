// ── The decision parts of a run: who decides, who writes, what is checked ───────────────────────────────────────────
// Wires src/engine to Zod for one run. The decision model (T1) is any OpenAI-compatible address: settings.decisionModel / decisionBaseUrl,
// else the linked model asked the same closed questions; a second, larger tier is tried when the first is unsure. The specialist (T2) is the
// linked model: it writes arguments, programs and words when a decision asks, and nothing else; what it writes comes back as data.
import { compressJournal } from '../../engine/compress.js'
import { infer } from '../../engine/model.js'
import { decisionsT1 } from '../../engine/policy/t1-decisions.js'
import { decisionPolicy, modelT1 } from '../../engine/policy/t1-model.js'
import { validate } from '../../shared/capability/kernel.js'
import { registry } from '../capability/bridge.js'
import { resolveCapability, toolNameOf } from '../capability/meta-tools.js'
import * as routineStore from '../schedules/routines.js'
import { decisionApiOf, decisionConfig } from './provider.js'
import { labelOf, reviseContext } from './routine-record.js'

// The writer is asked for words only. A transcript full of tool calls, with no tools offered, makes a model imitate them as text: so what the
// engine did is told as plain lines, and the writer is told it cannot call anything.
const WRITER_RULES =
  'You are writing the reply now. You cannot call tools here and must not write tool calls, markup or code to run. Answer in plain words, in the language of the person, using what the steps already done returned. Do not say what you would do; say what is true.'
// a routine is written or revised as a program: the one place the writer may write code, and it still calls nothing
const AUTHOR_RULES =
  'You are writing a routine for the decision model now. You cannot call tools here. Answer with the whole program in one code block, then one line saying what it does. Do not describe what you would write.'
function plainTranscript(messages) {
  const out = []
  for (const m of messages) {
    if (m.role === 'assistant' && m.tool_calls?.length)
      out.push({
        role: 'assistant',
        content: m.tool_calls
          .map((c) => `[I ran ${c.function.name} ${String(c.function.arguments).slice(0, 200)}]`)
          .join('\n'),
      })
    else if (m.role === 'tool')
      out.push({ role: 'user', content: `[Result of that step]\n${String(m.content).slice(0, 8000)}` })
    else if (m.role === 'assistant' && !m.content) continue
    else out.push(m)
  }
  return out
}

const NOTES_RULES =
  'You are working a request out before the answer is written. You cannot call tools here. Write short notes: the facts that matter, the steps, what is uncertain. Do not address the person; the notes are for the next step. Never write lines that start with "[I ran" or "[Result": those mark what already happened and are not for you to write.'

/** What a decisions-only run did, as plain lines made from the journal: one line for each call, with how it went. */
export function doneList(entries) {
  const named = new Map(entries.filter((e) => e.kind === 'act').map((e) => [e.callId, e.capability]))
  const lines = entries
    .filter((e) => e.kind === 'result')
    .map(
      (e) =>
        `${e.ok ? '✓' : '✗'} ${named.get(e.callId) || 'step'}: ${String(e.text).replace(/\s+/g, ' ').slice(0, 140)}`,
    )
  return lines.length ? `Done, step by step:\n${lines.join('\n')}` : 'Nothing needed doing.'
}

const CORE_FIRST = [
  'zod_set',
  'zod_setting',
  'zod_routine',
  'zod_ui',
  'files_list',
  'files_read',
  'routine_run',
  'routine_save',
]

// A model on the provider's Decisions API is asked typed questions; any other is a tool-calling chat model (told once, from the provider's own list)
function autoT1(cfg, settings, extra) {
  let inner = null
  return {
    tier: cfg.tier,
    async decide(args) {
      if (!inner) {
        const api = await decisionApiOf(cfg, settings, { fetchImpl: extra.fetchImpl, signal: args.signal })
        inner = (api === 'decisions' ? decisionsT1 : modelT1)({ ...cfg, ...extra })
        extra.onApi?.({ tier: cfg.tier, model: cfg.model, address: cfg.baseUrl, api })
      }
      return inner.decide(args)
    },
  }
}

/** The models that decide, smallest first: the decision model if one is set, then the linked model. */
function decisionTiers(settings, cfg, extra = {}, decideOnly = false) {
  const tiers = []
  const dcfg = decisionConfig(settings)
  if (dcfg?.ready) tiers.push(autoT1({ ...dcfg, tier: 'T1' }, settings, extra))
  if (decideOnly && dcfg?.ready) return tiers // a routine of decisions only: the decision model alone, the language model is never asked to decide
  if (cfg.ready && !(dcfg?.ready && dcfg.baseUrl === cfg.baseUrl && dcfg.model === cfg.model))
    tiers.push(autoT1({ ...cfg, tier: dcfg?.ready ? 'T1b' : 'T1' }, settings, extra))
  return tiers
}

export function decisionParts({
  settings,
  cfg,
  lean = '',
  writer = cfg,
  decideOnly = false,
  tools,
  system,
  paint,
  fetchImpl,
  journal,
  runId,
  signal,
  maxTokensField,
  onEscalate,
  onApi,
}) {
  const extra = {
    fetchImpl,
    maxTokensField,
    tools: () => tools,
    onApi,
    picks: () => picks,
    // what the decision model uses to show the person things: the whole last result (the state keeps only a clip), whether anyone can write words, and a
    // writer's plain list of what is missing, which the decision model turns into a form
    lastResult: () => journal.read(runId).findLast((e) => e.kind === 'result')?.text || '',
    canWrite: () => writer.ready && !decideOnly,
    writeAsk: (state, sig) => writeAsk(state, sig),
  }
  const policy = decisionPolicy({
    tiers: decisionTiers(settings, cfg, extra, decideOnly),
    capabilities: () => new Set(tools.keys()),
    onEscalate,
  })

  // a capability's own arguments check (the one a direct call would meet), so a bad program or argument list is refused before the gate
  const validateArgs = (name, args) => {
    const cap = resolveCapability(name)
    if (!cap) return ''
    const r = validate(cap.input, args ?? {})
    return r.error || ''
  }

  const shortlist = (objective, entries) => {
    const lastGist = entries.findLast((e) => e.kind === 'result' || e.kind === 'obs')?.text || ''
    const found = registry
      .find(`${objective} ${String(lastGist).slice(0, 80)}`, 8)
      .map((c) => ({ id: toolNameOf(c), summary: c.summary, risk: c.risk }))
    const core = CORE_FIRST.filter((n) => tools.has(n)).map((n) => ({
      id: n,
      summary: String(tools.get(n).description || '')
        .split('\n')[0]
        .slice(0, 120),
      risk: tools.get(n).replay === 'safe' ? 'read' : 'exec',
    }))
    const seen = new Set()
    return [...core, ...found].filter((c) => tools.has(c.id) && !seen.has(c.id) && seen.add(c.id)).slice(0, 8)
  }

  let firstDelta = true
  const stream = (d) => {
    if (firstDelta && paint.chatText) paint.token('\n\n')
    firstDelta = false
    paint.token(d)
  }
  // the words the decision model writes as it decides reach the chat as they are written (a call it makes after them is narration)
  const decide = policy.decide.bind(policy)
  policy.decide = (a) => {
    firstDelta = true
    return decide({ ...a, onText: stream, onThinking: (t) => paint.think(t) })
  }
  // the model that writes: a hard problem (the decision model says so) goes to the strong one, a simple request to the fast one; unset, the writer is the writer
  const tierModel = (d) => {
    const m = String(
      (d?.writer === 'strong' ? settings.decisionWriterStrong : settings.decisionWriterFast) || '',
    ).trim()
    return m || writer.model
  }
  const t2 = (extraArgs) => ({
    baseUrl: writer.baseUrl,
    apiKey: writer.apiKey,
    model: writer.model,
    signal,
    fetchImpl,
    maxTokensField,
    ...extraArgs,
  })
  const withBrief = (messages, text, sys = system) => [
    { role: 'system', content: sys },
    ...messages,
    ...(text ? [{ role: 'user', content: text }] : []),
  ]

  // the writer lists, in a few plain words, what is still needed from the person: the decision model builds the form from that list
  const writeAsk = async (state, sig) => {
    if (!writer.ready || decideOnly) return ''
    const r = await infer(
      t2({
        signal: sig || signal,
        messages: [
          {
            role: 'system',
            content:
              'Answer with ONLY a short list, separated by commas, of what you still need to ask the person to do their objective: for example "their name, the date, how many people, whether to overwrite it". Plain words, at most 6 items, no numbering, no full sentence.',
          },
          {
            role: 'user',
            content: `Objective: ${state.objective}\nSo far: ${(state.history || [])
              .slice(-4)
              .map((h) => JSON.stringify(h).slice(0, 160))
              .join('; ')}`,
          },
        ],
      }),
    )
    return String(r.text || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 300)
  }

  const ops = {
    // the specialist writes a call to ONE capability; what it writes is arguments, never a decision
    async construct(d, { messages }) {
      if (!writer.ready) return null
      const tool = tools.get(d.for)
      const r = await infer(
        t2({
          model: tierModel(d),
          // the arguments of a plain tool need who Zod is and the tool's own schema, not the whole manual: a program (routine_run) keeps the manual,
          // it is where the calls are written. A short prompt and a capped answer are what make this step fast.
          messages: withBrief(
            messages,
            `[Write the call to ${d.for}${d.brief ? `: ${d.brief}` : ''}. Answer by calling it.]`,
            d.kind === 'program' ? system : lean || system,
          ),
          maxTokens: d.kind === 'program' ? 6000 : 1500,
          tools: [tool],
          extraBody: { tool_choice: { type: 'function', function: { name: d.for } } },
        }),
      )
      const call = r.toolCalls.find((c) => c.name === d.for)
      if (!call) return { ok: false, error: 'the specialist did not write a call', value: {} }
      if (call.arguments?.__unparsed) return { ok: false, error: 'the arguments were not valid JSON', value: {} }
      return { ok: true, value: call.arguments }
    },

    // the specialist writes words; its tool calls, if it makes any, are ignored: it never chooses what happens next
    async generate(d, { messages }) {
      // decisions only: the reply is the list of what was done, made from the journal, not written by a language model
      if (decideOnly && d.role === 'answer') return { ok: true, text: doneList(journal.read(runId)) }
      // notes for the next step are made from the brief itself: a model call here only copied the transcript back (5 s for nothing)
      if (d.role === 'reason') return { ok: true, text: `Notes: ${String(d.brief || '').slice(0, 600)}` }
      if (!writer.ready) return null
      firstDelta = true
      const r = await infer(
        t2({
          model: tierModel(d),
          messages: [
            {
              role: 'system',
              content: `${lean || system}\n\n${d.role === 'reason' ? NOTES_RULES : d.role === 'author' ? AUTHOR_RULES : WRITER_RULES}`,
            },
            ...plainTranscript(messages),
            ...(d.brief ? [{ role: 'user', content: `[${d.role === 'author' ? withRecord(d.brief) : d.brief}]` }] : []),
          ],
          onText: d.role === 'answer' ? stream : undefined,
          onThinking: (t) => paint.think(t),
        }),
      )
      // the notes of a 'reason' step are never a copy of the transcript's own "[I ran …]" lines (the writer imitates them): that is no note
      const echo = /^\s*(\[(I ran|Result of that step)[^\]]*\]\s*)+$/.test(r.text)
      return { ok: !!r.text.trim() && !echo, text: r.text, usage: r.usage }
    },

    compress: () =>
      compressJournal({
        journal,
        run: runId,
        summarize: async (transcript) =>
          (
            await infer(
              t2({
                messages: [
                  {
                    role: 'system',
                    content:
                      'Keep decisions, file paths, names, errors and what is still to do; drop the rest. Answer with the summary only.',
                  },
                  { role: 'user', content: transcript },
                ],
              }),
            )
          ).text,
      }),
  }

  // targets chosen among what another capability lists: the open tabs for closing or showing one, the numbered elements of the page for a click
  const json = (text) => {
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  }
  const host = (u) => {
    try {
      return new URL(u).host
    } catch {
      return ''
    }
  }
  const tabsOf = (text) =>
    (Array.isArray(json(text)) ? json(text) : [])
      .filter((t) => t?.id != null)
      .map((t) => ({
        id: String(t.id),
        label: `${t.title || 'untitled'} (${host(t.url)})${t.active ? ' - the active tab' : ''}`,
      }))
  const elementsOf = (text) =>
    (json(text)?.elements || [])
      .filter((e) => e?.ref != null && (e.label || e.role || e.placeholder))
      .map((e) => ({
        id: String(e.ref),
        label: `${e.label || e.placeholder || e.role} (${e.role || e.tag}${e.type ? ` ${e.type}` : ''})`,
      }))
  const picks = {
    browser_close_tab: { from: 'browser_tabs', param: 'tabId', numeric: true, candidates: tabsOf },
    browser_activate: { from: 'browser_tabs', param: 'tabId', numeric: true, candidates: tabsOf },
    browser_click: { from: 'browser_snapshot', param: 'ref', numeric: true, candidates: elementsOf },
    browser_hover: { from: 'browser_snapshot', param: 'ref', numeric: true, candidates: elementsOf },
  }
  // each routine with how it has gone (routine-record.js): the decision model sees what worked and what keeps failing
  const routines = () => {
    try {
      return routineStore
        .list()
        .filter((r) => r.enabled !== false)
        .map((r) => labelOf(r.id, routineStore.runs(r.id, 20)))
    } catch {
      return []
    }
  }
  // a brief that names a failing routine carries its program and its last errors to the writer
  const withRecord = (brief) => {
    try {
      return reviseContext(brief, {
        ids: routineStore.list().map((r) => r.id),
        runs: (id) => routineStore.runs(id, 20),
        source: (id) => routineStore.get(id)?.source || '',
      })
    } catch {
      return brief
    }
  }
  return { policy, ops, shortlist, validateArgs, routines, writer, picks }
}
