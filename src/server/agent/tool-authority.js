import { createHash } from 'node:crypto'
import { personOnly } from '../../shared/person-only.js'
import { callAuthorityKey, canonicalValue, readCallAuthority, toolAllowed } from '../../shared/tool-authority.js'
import { registry } from '../capability/bridge.js'
import { approvalSentence } from '../capability/do-approval.js'
import { resolveCapability, toolNameOf } from '../capability/meta-tools.js'
import { scriptInspection } from '../capability/script-tool.js'
import { runHook } from '../schedules/routine-hooks.js'
import { approvalFor, extraApprovalFor } from './core-tools.js'
import { policyOf } from './tool-policy.js'

export function capabilityOfCall(name, args = {}) {
  const routed = name === 'capability_do'
  const cap = resolveCapability(routed ? args.id : name)
  const tool = cap ? toolNameOf(cap) : name
  return {
    cap,
    tool,
    targetArgs: routed ? (args.args && typeof args.args === 'object' ? args.args : {}) : args,
    set: cap?.override?.() || policyOf(tool),
    changes: name === 'routine_run' ? null : cap?.risk !== 'read',
  }
}

export function approvalNeed(call, said) {
  const { cap, tool, targetArgs, set } = call
  if (!cap) return said || (set === 'ask' ? `use ${tool}` : '')
  return approvalSentence(cap, registry.decide(cap, targetArgs, { override: set }), set, said)
}

const block = (text) => ({ block: text })
const RESTARTED = 'Zod restarted before this run had server authority, so the call was not done. Ask again to retry.'
const RESTARTED_APPROVAL =
  'Zod restarted while this call was waiting for approval, so it was not done. Ask again to retry.'
const argsHash = (args) =>
  createHash('sha256')
    .update(JSON.stringify(canonicalValue(args || {})))
    .digest('hex')
const sameAuthority = (prior, run, call) =>
  !!prior &&
  prior.argsHash === argsHash(call.arguments) &&
  prior.source === run.source &&
  JSON.stringify(prior.program || null) === JSON.stringify(run.program || null) &&
  JSON.stringify(prior.tools || null) === JSON.stringify(run.agentTools || null) &&
  prior.readOnly === (run.readOnly === true)

function restriction(run, api, call, info, tellChat) {
  if (!run) {
    tellChat(api.conversationId, RESTARTED)
    return block(RESTARTED)
  }
  if (run.agentTools && !toolAllowed(run.agentTools, call.name))
    return block(`This request is not given the tool "${call.name}", so it was not done. Say so, or do it without it.`)
  if (run.agentTools && !toolAllowed(run.agentTools, info.tool))
    return block(
      `This request is not given the target tool "${info.tool}", so it was not done. Say so, or do it without it.`,
    )
  if (info.set === 'off')
    return block(
      `The person turned "${info.tool}" off, so it was not done. They can turn it on again under Connectors.`,
    )
  return null
}

function inspectCall(call, info, run, api, context) {
  if (call.name !== 'routine_run' && info.tool !== 'routine_run') return null
  return scriptInspection(
    call.name === 'routine_run' ? call.arguments : info.targetArgs,
    extraApprovalFor,
    undefined,
    run.agentTools,
    api?.signal || context?.abortSignal,
  )
}

function modeBlock(run, inspection, info) {
  const changes = inspection ? inspection.changes > 0 : info.changes
  if (!(run.planMode || run.readOnly) || !changes) return null
  return block(
    `${run.planMode ? 'Plan mode is on' : 'This is a read-only run'}, so nothing is changed or run yet. Finish with reads, searches and a plan instead.`,
  )
}

async function approvalText(info, inspection, pluginCall) {
  if (inspection) return inspection.card
  return (
    approvalFor(info.tool, info.targetArgs) ||
    (await pluginCall('approvalFor', info.tool, info.targetArgs)) ||
    (await extraApprovalFor(info.tool, info.targetArgs))
  )
}

async function askPerson(run, need, api, context) {
  const signal = api?.signal || context?.abortSignal
  if (!signal) return run.ask(`The agent wants to: ${need}.\nAllow it?`)
  if (signal.aborted) throw new Error('stopped')
  let onAbort
  const stopped = new Promise((_, reject) => {
    onAbort = () => reject(new Error('stopped'))
    signal.addEventListener('abort', onAbort, { once: true })
  })
  try {
    return await Promise.race([run.ask(`The agent wants to: ${need}.\nAllow it?`), stopped])
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

function unattendedBlock(need) {
  return `This needs a person's approval and nobody is watching this run, so it was not done: ${need}. Say so and carry on with what you can do without it.`
}

async function decideApproval(need, info, run, call, api, context, pluginCall, tellChat) {
  if (!need) return { approved: true }
  // what only the person may decide (shared/person-only.js) is asked every time: Auto mode and a plugin's "fine unattended" do not answer for them
  const always = info.cap?.alwaysAsk || personOnly(info.tool, info.targetArgs) || personOnly(call.name, call.arguments)
  if (run.unattended) {
    if (!always && (await pluginCall('unattendedOk', info.tool, info.targetArgs))) return { approved: true }
    return { block: unattendedBlock(need) }
  }
  // a resumed run in Auto mode goes on as it did before the restart; with Auto off, the person asks again
  if (run.resumed && !(run.yolo && !always)) {
    tellChat(api.conversationId, RESTARTED_APPROVAL)
    return { block: RESTARTED_APPROVAL }
  }
  if (run.yolo && !always) return { approved: true }
  const asked = Date.now()
  const ok = await askPerson(run, need, api, context)
  const unanswered = !ok && Date.now() - asked >= 115000
  if (unanswered)
    return {
      block: `Nobody answered the Allow / Deny card in two minutes, so this was not done: ${need}. Say what is waiting on their answer and stop.`,
    }
  if (!ok)
    return {
      block: `The person did not allow this, so it was not done: ${need}. Do not try to get the same result another way; say plainly what you could not do and why.`,
    }
  return { approved: true }
}

async function rememberAuthority(call, info, run, api, context, inspection) {
  const callId = api?.callId || call.id || call.toolCallId
  const approved = !inspection || inspection.ok
  await api.memo(
    callAuthorityKey(callId),
    {
      callId,
      tool: call.name,
      targetTool: info.tool,
      argsHash: argsHash(call.arguments),
      source: run.source,
      program: run.program || null,
      reason: `agent:${info.tool}`,
      preapproved: true,
      tools: run.agentTools || null,
      readOnly: run.readOnly === true,
      yolo: run.yolo === true, // the person's own Auto switch (attended runs only): see script-tool.js alsoAllow
      ...(inspection
        ? {
            scriptCode: String(info.targetArgs.code || ''),
            effects: approved ? inspection.effects : [],
            scriptRoutines: approved ? inspection.routines : [],
          }
        : {}),
    },
    context,
  )
}

export function createToolGate({ live, pluginCall, tellChat }) {
  return async (call, api, context) => {
    const run = live.get(api.conversationId)
    const info = capabilityOfCall(call.name, call.arguments)
    const denied = restriction(run, api, call, info, tellChat)
    if (denied) return denied
    // a routine that is on may refuse a call (its hooks.js, read-only; it can say no, never yes)
    const mode = await runHook('tool.call', { tool: info.tool, args: info.targetArgs })
    if (mode?.deny) return block(`A routine that is on stopped this, so it was not done: ${mode.deny}`)
    const prior = await readCallAuthority(api, call.name, context)
    const alreadyApproved = sameAuthority(prior, run, call)
    const inspection = await inspectCall(call, info, run, api, context)
    const blocked = modeBlock(run, inspection, info)
    if (blocked) return blocked
    const said = await approvalText(info, inspection, pluginCall)
    const decision = alreadyApproved
      ? { approved: true }
      : await decideApproval(approvalNeed(info, said), info, run, call, api, context, pluginCall, tellChat)
    if (decision.block) return block(decision.block)
    if (!alreadyApproved) await rememberAuthority(call, info, run, api, context, inspection)
    return undefined
  }
}
