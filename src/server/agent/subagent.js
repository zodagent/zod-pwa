// zod.agent.run({ task }): a sub-agent in a chat of its own. A routine (or the model, from a routine) hands a self-contained job over, the
// sub-agent works on it with the same tools in its own chat (shown under the parent in the sidebar, with its own spinner and Stop), and the
// routine gets its final answer back. Several can run at once (Promise.all); a sub-agent may not start sub-agents of its own.
import { defineCapability } from '../../shared/capability/kernel.js'
import { clip } from '../../shared/text/clip.js'
import { registry } from '../capability/bridge.js'
import { getRun, updateRun } from '../chat/chat-files.js'
import { effectiveSettings } from '../core/folder-settings.js'
import { getHub } from '../hub/host.js'
import { chatOf } from './conversation-map.js'
import { createRunAuthority, runAuthorityFor } from './run-authority.js'

const MAX_SUBS = 4 // running at once under one parent
const MAX_ALL = 8 // running at once in the whole app
const MAX_DEPTH = 2 // a sub-agent may start sub-agents of its own, which may not start any more
let counter = 0
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

const finalText = (runId) => {
  const msgs = getRun(runId)?.messages || []
  const said = msgs.filter((m) => m.role === 'assistant' && String(m.text || '').trim())
  const last = msgs.findLast((m) => m.role === 'assistant')
  return {
    text: String(said.at(-1)?.text || '').trim(),
    calls: msgs.reduce((n, m) => n + (m.toolRuns?.length || 0), 0),
    error: last?.error?.message || '',
  }
}

/** How many sub-agents deep a chat is: 0 for an ordinary chat, 1 for its sub-agent, 2 for that one's. */
export function subDepth(runId, read = getRun) {
  let depth = 0
  for (let id = runId, hops = 0; String(id).startsWith('sub-') && hops < 10; hops++) {
    depth++
    id = read(id)?.subagentOf || ''
  }
  return depth
}

async function runSubAgent({ task, name, timeoutSec = 540, decide = false, allow = null }, ctx) {
  const hub = getHub()
  if (!hub?.startChat) throw new Error('sub-agents need the running app (no server to start a chat in)')
  const parentRun = chatOf(ctx.api?.conversationId) || ''
  if (subDepth(parentRun) >= MAX_DEPTH)
    throw new Error(`sub-agents go ${MAX_DEPTH} levels deep at most: do this part yourself`)
  const parentAuthority = ctx.api?.conversationId ? runAuthorityFor(ctx.api.conversationId) : null
  const live = [...(globalThis.__zodSubRuns ||= new Set())]
  if (live.length >= MAX_ALL) throw new Error(`at most ${MAX_ALL} sub-agents at once in all`)
  if (live.filter((id) => getRun(id)?.subagentOf === (parentRun || undefined)).length >= MAX_SUBS)
    throw new Error(`at most ${MAX_SUBS} sub-agents at once under one chat`)
  const runId = `sub-${Date.now().toString(36)}-${++counter}`
  const title = clip(String(name || task).replace(/\s+/g, ' '), 60)
  updateRun(
    runId,
    (r) => {
      r.subagentOf = parentRun || undefined
      r.title = title
    },
    { create: true, title },
  )
  const authority = createRunAuthority({
    source: parentAuthority?.source || 'agent',
    attended: parentAuthority?.attended === true,
    readOnly: parentAuthority?.readOnly === true,
    tools: Array.isArray(allow) && allow.length ? allow : parentAuthority?.tools || null,
  })
  const started = await hub.startChat(
    {
      runId,
      requestId: runId,
      mode: 'chat',
      prompt: String(task),
      settings: decide ? { ...effectiveSettings(), decideOnly: true } : effectiveSettings(),
    },
    authority,
  )
  if (!started?.ok) throw new Error(started?.error || 'the sub-agent could not start')
  globalThis.__zodSubRuns.add(runId)
  const stop = () => void hub.stopChat?.(runId)
  ctx.signal?.addEventListener?.('abort', stop, { once: true })
  const until = Date.now() + Math.max(10, Math.min(3600, Number(timeoutSec) || 900)) * 1000
  try {
    while (hub.isChatActive(runId)) {
      if (Date.now() > until) {
        stop()
        throw new Error(
          `the sub-agent did not finish within ${Math.round((until - Date.now()) / 1000)} s and was stopped`,
        )
      }
      await wait(500)
    }
  } finally {
    globalThis.__zodSubRuns.delete(runId)
    ctx.signal?.removeEventListener?.('abort', stop)
  }
  const done = finalText(runId)
  return { chat: runId, title, answer: done.text, toolCalls: done.calls, ...(done.error ? { error: done.error } : {}) }
}

registry.add(
  defineCapability({
    id: 'agent.run',
    tool: 'agent_run',
    summary:
      'Give a self-contained job to a sub-agent in its own chat and get its final answer (it has the same tools).',
    input: {
      json: {
        type: 'object',
        properties: {
          task: { type: 'string', description: 'everything the sub-agent needs to know: it does not see this chat' },
          name: { type: 'string', description: 'a short title for its chat' },
          timeoutSec: { type: 'number', description: 'default 540, at most 3600' },
        },
        required: ['task'],
        additionalProperties: false,
      },
    },
    risk: 'exec',
    confirm: (a) => `Start a sub-agent: ${clip(String(a.task || ''), 120)}`,
    run: (args, ctx) => runSubAgent(args, ctx),
  }),
  { replace: true },
)

// agent.decide: the same, with the decision model alone. It decides each next step and runs the capabilities; no language model decides or writes, so
// it is fast and cheap. A routine made of known steps (check this, set that, run those) is one call: zod.agent.decide({ goal, allow }).
registry.add(
  defineCapability({
    id: 'agent.decide',
    tool: 'agent_decide',
    summary:
      'Give a job to the decision model alone: it decides each step and runs capabilities, no language model writes. Fast, cheap.',
    input: {
      json: {
        type: 'object',
        properties: {
          goal: { type: 'string', description: 'the job, in a sentence or two' },
          allow: {
            type: 'array',
            items: { type: 'string' },
            description: 'the capabilities it may use (names such as zod_set or files_read)',
          },
          timeoutSec: { type: 'number', description: 'default 120, at most 3600' },
        },
        required: ['goal'],
        additionalProperties: false,
      },
    },
    risk: 'exec',
    confirm: (a) => `Let the decision model do this: ${clip(String(a.goal || ''), 120)}`,
    run: (args, ctx) =>
      runSubAgent(
        {
          task: args.goal,
          name: `Decide: ${args.goal}`,
          decide: true,
          allow: args.allow,
          timeoutSec: args.timeoutSec || 120,
        },
        ctx,
      ),
  }),
  { replace: true },
)
