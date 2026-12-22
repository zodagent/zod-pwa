// ── T1: the decision model, with tool calling ───────────────────────────────────────────────────────────────────────
// This is the harness's intelligence. The model reads the StateView (a compact picture of the work, never the transcript) and answers the way
// any tool-calling model does: it calls a capability, or one of a few control tools, or says words. The engine turns that into ONE Decision,
// checks it (contract.js), gates it and runs it. Any OpenAI-compatible address serves it, a 350M-2B model on llama.cpp or Ollama, or a
// larger one: the harness does not change, only the address.
//   a capability call      -> act        finish(status, say)    -> finish        ask_person(text)       -> ask
//   write_words(role,brief) -> generate   delegate_call(capability, brief) -> construct   compress_context() -> compress
//   plain text             -> finish with those words
import { validateDecision } from '../contract.js'
import { infer } from '../model.js'

const INSTRUCTIONS = `You operate Zod, a computer assistant. You are given the state of the work as JSON ("objective", "history", "last", "shortlist", "pending").
Call tools to act. When the work is done, call finish. You may answer short things yourself in plain words.
For long writing, explanations, summaries or hard programs call write_words or delegate_call: a specialist writes it and you decide what happens next.
Look at "last": if it failed, fix the call or stop; never repeat a failing call. The engine asks the person when a call needs permission: never ask for it yourself.`

const FINAL_REPORT =
  'Your last step ended without a final message. Reply now, in a few lines and with no tool calls: what you did, what you found (the evidence first), and anything you did not do and why.'

const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false })
/** The control tools: how the decision model says something that is not a capability. */
const CONTROL = {
  finish: {
    verb: 'finish',
    description: 'The work is done (or cannot be done). Say what happened in a few words.',
    parameters: obj({ status: { type: 'string', enum: ['done', 'blocked'] }, say: { type: 'string' } }, ['say']),
    decision: (a) => ({ op: 'finish', status: a.status === 'blocked' ? 'blocked' : 'done', say: String(a.say ?? '') }),
  },
  ask_person: {
    description: 'You need the person to tell you something. Ask one short question.',
    parameters: obj({ text: { type: 'string' } }, ['text']),
    decision: (a) => ({ op: 'ask', text: String(a.text ?? '') }),
  },
  write_words: {
    description:
      'Have a specialist write words: an answer, an explanation, a summary. Say in "brief" what it must cover.',
    parameters: obj({ role: { type: 'string', enum: ['answer', 'summarise'] }, brief: { type: 'string' } }, ['role']),
    decision: (a) => ({
      op: 'generate',
      role: a.role === 'summarise' ? 'summarise' : 'answer',
      brief: String(a.brief ?? ''),
    }),
  },
  delegate_call: {
    description:
      'Have a specialist write the arguments or the program for one capability, then run it. Use it for a program (routine_run) or a long argument.',
    parameters: obj({ capability: { type: 'string' }, brief: { type: 'string' } }, ['capability']),
    decision: (a) => ({
      op: 'construct',
      for: String(a.capability ?? ''),
      kind: a.capability === 'routine_run' ? 'program' : 'args',
      brief: String(a.brief ?? ''),
    }),
  },
  compress_context: {
    description: 'The context is nearly full: summarise the older turns.',
    parameters: obj({}),
    decision: () => ({ op: 'compress' }),
  },
}

const controlTools = () =>
  Object.entries(CONTROL).map(([name, c]) => ({ name, description: c.description, parameters: c.parameters }))

/** What the model's reply means as a decision: the first control call, else every capability call, else its words as the answer. */
export function decisionOf(reply) {
  const control = reply.toolCalls.find((c) => CONTROL[c.name])
  if (control) return CONTROL[control.name].decision(control.arguments || {})
  if (reply.toolCalls.length) {
    const bad = reply.toolCalls.find((c) => c.arguments?.__unparsed)
    if (bad) return null
    return { op: 'act', calls: reply.toolCalls.map((c) => ({ id: c.id, capability: c.name, args: c.arguments || {} })) }
  }
  const words = String(reply.text || '').trim()
  return words ? { op: 'finish', status: 'done', say: words } : null
}

/**
 * @param {{ baseUrl: string, model: string, apiKey?: string, tier?: string, fetchImpl?: typeof fetch, maxTokens?: number,
 *   maxTokensField?: string, tools: () => Map<string, object> }} cfg
 */
export function modelT1(cfg) {
  return {
    tier: cfg.tier || 'T1',
    async decide({ state, signal, onText, onThinking }) {
      const known = cfg.tools()
      const offered = state.shortlist.map((c) => known.get(c.id)).filter(Boolean)
      const r = await infer({
        baseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey,
        model: cfg.model,
        messages: [
          { role: 'system', content: INSTRUCTIONS },
          { role: 'user', content: JSON.stringify(state) },
        ],
        tools: [...offered, ...controlTools()],
        signal,
        onText,
        onThinking,
        fetchImpl: cfg.fetchImpl,
        maxTokens: cfg.maxTokens ?? 1500,
        maxTokensField: cfg.maxTokensField,
        retries: 1,
        extraBody: { temperature: 0 },
      })
      return { raw: decisionOf(r), usage: r.usage }
    },
  }
}

/**
 * The models that decide, in order (the small one, then a larger one if configured): the first valid decision wins. A model that cannot be
 * reached or answers nothing usable is passed over (`onEscalate` says why); none left and the person is asked, so a run never invents a step.
 */
export function decisionPolicy({ tiers, onEscalate, threshold = 0 }) {
  return {
    name: 'decision',
    // a choice among named candidates, asked of the first tier that can (a decisions model); null when none can or it is not sure
    async choose(args) {
      for (const t of tiers) {
        if (typeof t.choose !== 'function') continue
        try {
          const r = await t.choose(args)
          if (r && r.p >= (threshold || 0.5)) return r
        } catch (e) {
          if (args.signal?.aborted) throw e
        }
      }
      return null
    },
    async decide({ state, signal, ...rest }) {
      if (!tiers.length)
        return {
          decision: {
            op: 'finish',
            status: 'blocked',
            say: 'No model is linked to decide with. Link one in Settings › Model provider.',
            why: 'no decision model',
            confidence: 1,
          },
          tier: 'none',
        }
      let unreachable = null
      let invalid = false
      let lowest = null
      for (const t of tiers) {
        let r
        try {
          r = await t.decide({ state, signal, ...rest })
        } catch (e) {
          if (signal?.aborted) throw e
          unreachable = e
          onEscalate?.({ from: t.tier, why: `unreachable: ${String(e?.message || e).slice(0, 120)}` })
          continue
        }
        unreachable = null
        if (r.raw) invalid = true
        const v = validateDecision(r.raw) // the engine checks the names it knows and tells the model what it got wrong
        // a model that gives probabilities (a decisions model) is held to a floor: below it the next tier is asked, and with none left the person is
        if (v.ok && r.probabilities && v.decision.confidence < threshold) {
          onEscalate?.({ from: t.tier, why: `confidence ${v.decision.confidence} below ${threshold}` })
          lowest = v.decision
          continue
        }
        if (v.ok) return { decision: v.decision, usage: r.usage, tier: t.tier, quiet: r.quiet ?? false }
        onEscalate?.({ from: t.tier, why: v.error })
      }
      if (lowest)
        return {
          decision: {
            op: 'ask',
            text: 'I am not sure what to do next. What would you like me to do?',
            why: 'below the confidence floor',
            confidence: 1,
          },
          tier: 'escalated',
        }
      if (unreachable) throw unreachable // no decision model could be reached: the caller reports the model as unavailable
      if (!invalid) {
        // every model answered with nothing. After work was done that is a missing account of it: the specialist is asked to write it. Before
        // any work it is a model that is not answering, and the caller tries the next one.
        if (state.history.some((h) => h.kind === 'obs'))
          return {
            decision: { op: 'finish', status: 'done', say: '', why: 'no account could be written', confidence: 1 },
            tier: 'escalated',
          }
        if (state.history.some((h) => h.kind === 'act'))
          return {
            decision: {
              op: 'generate',
              role: 'answer',
              brief: FINAL_REPORT,
              why: 'the work ended without an account of it',
              confidence: 1,
            },
            tier: 'escalated',
          }
        throw new Error('the model returned an empty answer')
      }
      return {
        decision: {
          op: 'ask',
          text: 'I am not sure what to do next. What would you like me to do?',
          why: 'no tier gave a usable decision',
          confidence: 1,
        },
        tier: 'escalated',
      }
    },
  }
}
