import { decisionPath } from '../core/data-root.js'
import { listFiles, readJson, removeFile, writeJson } from '../core/files.js'
import { assertNormalOperation } from '../core/maintenance.js'
import { once } from '../core/once.js'

const trusted = new WeakSet()
const active = once(() => new Map())
// one record per conversation: <config>/decisions/run-authority/<conversation number>.json (it holds the chat's run id too).
// These records say what a run may do, so they live outside the data folder: a backup never takes them and a restore can never plant one
const fileFor = (conversationId) => decisionPath('run-authority', `${Number(conversationId)}.json`)

const toolsOf = (tools) =>
  Array.isArray(tools) && tools.length
    ? Object.freeze(tools.filter((tool) => typeof tool === 'string' && tool).slice(0, 1000))
    : null

export function createRunAuthority({
  source,
  attended = false,
  readOnly = false,
  instructions = null,
  tools = null,
  program = null,
}) {
  if (!source) throw new Error('a run needs a server authority source')
  const resourceProgram =
    program &&
    typeof program.id === 'string' &&
    program.id &&
    Number.isInteger(program.revision) &&
    program.revision > 0 &&
    typeof program.definitionHash === 'string'
      ? Object.freeze({
          id: String(program.id).slice(0, 200),
          revision: program.revision,
          definitionHash: program.definitionHash,
        })
      : null
  const authority = Object.freeze({
    source: String(source),
    attended: attended === true,
    readOnly: readOnly === true,
    instructions: typeof instructions === 'string' && instructions.trim() ? instructions : null,
    tools: toolsOf(tools),
    program: resourceProgram,
  })
  trusted.add(authority)
  return authority
}

export function trustedRunAuthority(value) {
  assertNormalOperation()
  return value && trusted.has(value) ? value : null
}

export function runAuthorityFor(conversationId) {
  const authority = active().get(String(conversationId))
  return authority ? trustedRunAuthority(authority) : null
}

// conversation number -> run id, from the records on disk
const readIndex = () => {
  const out = {}
  for (const name of listFiles(decisionPath('run-authority'))) {
    const m = /^(\d+)\.json$/.exec(name)
    if (m) out[m[1]] = String(readJson(decisionPath('run-authority', name), null)?.runId || '')
  }
  return out
}

const snapshotOf = (authority) => ({
  source: authority.source,
  attended: authority.attended,
  readOnly: authority.readOnly,
  instructions: authority.instructions,
  tools: authority.tools ? [...authority.tools] : null,
  program: authority.program ? { ...authority.program } : null,
})

export function persistRunAuthority(conversationId, runId, authority, { agentTools = null, planMode = false } = {}) {
  const trustedAuthority = trustedRunAuthority(authority)
  if (!trustedAuthority) throw new Error('a run needs a server-issued authority')
  const id = Number(conversationId)
  if (!Number.isInteger(id) || id <= 0) throw new Error('a run authority needs a durable conversation id')
  const record = {
    version: 1,
    conversationId: id,
    runId: String(runId || ''),
    authority: snapshotOf(trustedAuthority),
    agentTools: toolsOf(agentTools),
    planMode: planMode === true,
  }
  writeJson(fileFor(id), record, 0o600)
  active().set(String(id), trustedAuthority)
  return record
}

export function storedRunAuthorities() {
  const index = readIndex()
  const records = []
  for (const [conversationId, runId] of Object.entries(index)) {
    const id = Number(conversationId)
    if (!Number.isInteger(id) || id <= 0) continue
    const record = readJson(fileFor(id), null)
    if (
      record?.version !== 1 ||
      record.conversationId !== id ||
      typeof record.runId !== 'string' ||
      !record.authority ||
      typeof record.authority.source !== 'string' ||
      !record.authority.source
    ) {
      forgetRunAuthority(id)
      continue
    }
    const authority = createRunAuthority({
      source: record.authority.source,
      attended: record.authority.attended,
      readOnly: record.authority.readOnly,
      instructions: record.authority.instructions,
      tools: record.authority.tools,
      program: record.authority.program,
    })
    active().set(String(id), authority)
    records.push({
      conversationId: id,
      runId: record.runId || String(runId || ''),
      authority,
      agentTools: toolsOf(record.agentTools),
      planMode: record.planMode === true,
    })
  }
  return records
}

export function forgetRunAuthority(conversationId) {
  const id = Number(conversationId)
  if (!Number.isInteger(id) || id <= 0) return
  active().delete(String(id))
  removeFile(fileFor(id))
}
