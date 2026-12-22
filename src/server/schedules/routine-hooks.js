// ── Routine hooks: a routine's hooks.js reacting to events ────────────────────────────────────────────────────────────────────────────
// hooks.js is ONE function expression, `async (event, e, state) => result`, run in the same sandbox as every script (no fs, network, imports or
// eval; its only reach is `zod`, and it runs READ-ONLY: a call that would change something is refused). The routine's header lists the events it
// handles (`hooks:`), the slash commands it answers (`commands:`) and the tools it gives the model (`tools:`). It runs only while the routine is
// on, only when the person has approved these exact files, never in safe mode, and is unloaded after three failures in a row. Any number of
// routines can be on: an event goes through each in name order (a deny stops it, a rewrite is passed on, the first text answers a command).
// What it may answer (all optional; nothing at all means "carry on"):
//   { deny: 'why' }              prompt.submit, tool.call: stop it, and say why
//   { rewrite: { text } }        prompt.submit: the words the model gets instead
//   { context: 'text' }          prompt.submit: more for the model to read
//   { text: 'reply' }            command.run: the answer, with no model call; tool.run: what the tool returned
//   { toast, status, sound }     a line the window shows once / keeps / one of its own sounds (chime, tick, alert)
//   { theme: 'forest' }          one of the window's built-in color themes while the routine is on ('' = the person's own)
//   { panel: { title, rows } }   ui.panel: what the routine's panel shows
//   { state: {…} }               what to remember for next time (64 KB)
// Contract: [[CONTRACT]].
import { defineCapability } from '../../shared/capability/kernel.js'
import { registry } from '../capability/bridge.js'
import { runScript } from '../capability/script.js'
import { statePath } from '../core/data-root.js'
import { readJson, writeJson } from '../core/files.js'
import {
  EVENTS,
  files,
  folderHash,
  hasCode,
  isApproved,
  isBroken,
  listFolders,
  markBroken,
  onFolders,
  readFolder,
  safeMode,
} from '../core/routine-folders.js'
import * as workspace from '../core/workspace.js'

const MAX_STATE = 64 * 1024
const SOUNDS = ['chime', 'tick', 'alert'] // the window plays these itself: a routine picks one, it never sends audio
const FAILS = 3
const storeFile = (name) => statePath('routines', 'store', `${name}.json`)
const failsFile = () => statePath('routines', 'fails.json')
const uiFile = () => statePath('routines', 'ui.json')
const sourceOf = (name, file) => workspace.read(`routines/${name}/${file}`)

const readStore = (name) => readJson(storeFile(name), {}) || {}
/** What the window shows for routines: a status line, a toast (shown once, by its time) and a panel. */
export const readUi = () => readJson(uiFile(), {}) || {}

const clip = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '')

function panelOf(p) {
  if (!p || typeof p !== 'object') return undefined
  const rows = (Array.isArray(p.rows) ? p.rows : [])
    .slice(0, 12)
    .map((r) =>
      typeof r === 'string' ? { text: clip(r, 200) } : { text: clip(r?.text, 200), ...(r?.dim ? { dim: true } : {}) },
    )
  return { title: clip(p.title, 60), rows }
}

/** What a hook answered, cut down to what is allowed (anything else is dropped, never trusted). */
function normalize(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out = {}
  if (v.deny != null) out.deny = clip(String(v.deny), 4096) || 'a routine stopped this'
  if (v.rewrite && typeof v.rewrite.text === 'string') out.rewrite = { text: clip(v.rewrite.text, 20000) }
  if (typeof v.context === 'string') out.context = clip(v.context, 4000)
  if (typeof v.text === 'string') out.text = clip(v.text, 20000)
  if ('value' in v) out.value = v.value
  if (typeof v.toast === 'string') out.toast = clip(v.toast, 200)
  if (typeof v.status === 'string') out.status = clip(v.status, 200)
  if (v.panel) out.panel = panelOf(v.panel)
  if (typeof v.theme === 'string' && /^[a-z]{0,20}$/.test(v.theme)) out.theme = v.theme // a built-in color theme, or '' for the person's own
  if (SOUNDS.includes(v.sound)) out.sound = v.sound
  if (v.state && typeof v.state === 'object' && JSON.stringify(v.state).length <= MAX_STATE) out.state = v.state
  return out
}

const wrap = (src) =>
  `const hook = (${src.trim().replace(/;\s*$/, '')}\n)\nreturn await hook(input.event, input.e, input.state)`

/** Run one event through a routine's hooks.js, read-only, with a time limit. -> { ok, result?, error? } (it never throws). */
export async function execute(name, event, e, { reg = registry, timeoutMs = 5000 } = {}) {
  const src = sourceOf(name, 'hooks.js')
  if (src == null) return { ok: false, error: `${name} has no hooks.js` }
  const r = await runScript({
    code: wrap(src),
    reg,
    mode: 'real',
    readOnly: true,
    timeoutMs,
    source: 'routine',
    why: `${name} ${event}`,
    input: { event, e, state: readStore(name) },
  })
  return r.ok ? { ok: true, result: normalize(r.value) } : { ok: false, error: String(r.error || 'failed') }
}

function countFailure(name, ok, error) {
  const all = readJson(failsFile(), {}) || {}
  const n = ok ? 0 : (all[name] || 0) + 1
  if (n !== (all[name] || 0)) writeJson(failsFile(), { ...all, [name]: n })
  if (!ok && n >= FAILS) markBroken(name, `${FAILS} failures in a row (${String(error).slice(0, 120)})`)
}

function remember(name, result) {
  if (result.state) writeJson(storeFile(name), result.state)
  if (result.toast || result.status != null || result.panel || result.theme != null || result.sound) {
    const was = readUi()
    writeJson(uiFile(), {
      ...was,
      from: name,
      ...(result.status != null ? { status: result.status } : {}),
      ...(result.panel ? { panel: result.panel } : {}),
      ...(result.toast ? { toast: { text: result.toast, at: Date.now() } } : {}),
      ...(result.theme != null ? { theme: result.theme } : {}),
      ...(result.sound ? { sound: { name: result.sound, at: Date.now() } } : {}),
    })
  }
}

/** The routines that are on and handle this event and may run: approved, not unloaded, hooks.js there. In name order. */
function handlers(event, what) {
  return onFolders().filter(
    (m) =>
      hasCode(m.name) &&
      sourceOf(m.name, 'hooks.js') != null &&
      isApproved(m.name) &&
      !isBroken(m.name) &&
      (event === 'command.run'
        ? m.commands.includes(what)
        : event === 'tool.run'
          ? m.tools.includes(what)
          : m.hooks.includes(event)),
  )
}

/**
 * Run an event through every routine that is on and handles it. Returns what they answered together (a deny stops at once, a rewrite
 * is passed to the next, context is joined, the first text or value answers a command or tool), or null when none handles it or all failed
 * (a failure is counted: a routine that fails three times in a row is unloaded). Nothing here throws, so a broken routine never breaks a chat.
 */
export async function runHook(event, e = {}, opts = {}) {
  let ev = e
  let merged = null
  const context = []
  for (const m of handlers(event, e.command ?? e.tool)) {
    const r = await execute(m.name, event, ev, opts)
    countFailure(m.name, r.ok, r.error)
    if (!r.ok) continue
    remember(m.name, r.result)
    merged = { ...(merged || {}), ...r.result }
    if (r.result.context) context.push(r.result.context)
    if (r.result.deny) break
    if (r.result.rewrite) ev = { ...ev, text: r.result.rewrite.text }
    if (('text' in r.result || 'value' in r.result) && (event === 'command.run' || event === 'tool.run')) break
  }
  if (merged && context.length) merged.context = context.join('\n\n').slice(0, 4000)
  return merged
}

// ── the model's tools: `tools:` in the header, answered by hooks.js on tool.run ───────────────────────────────────────────────────
const ANY_OBJECT = { json: { type: 'object', additionalProperties: true } }
const familyOf = (name) => `rt_${name.replace(/-/g, '_')}`

/** Put the tools of every routine that is on into the registry (and take every other routine's out). Safe to call again. */
export function registerRoutineTools(reg = registry) {
  for (const c of reg.list({ prefix: 'rt_' })) reg.remove(c.id)
  const added = []
  for (const m of onFolders()) {
    if (!hasCode(m.name) || !isApproved(m.name) || isBroken(m.name)) continue
    for (const tool of m.tools) {
      const id = `${familyOf(m.name)}.${tool}`
      reg.add(
        defineCapability({
          id,
          summary: `Tool of the routine "${m.title}": ${m.when || tool}`,
          input: ANY_OBJECT,
          risk: 'read', // hooks.js runs read-only, so a tool of a routine can only look
          run: async (args) => {
            const r = await runHook('tool.run', { tool, args })
            if (!r) throw new Error(`the routine ${m.name} did not answer ${tool}`)
            return 'value' in r ? r.value : r.text
          },
        }),
        { replace: true },
      )
      added.push(id)
    }
  }
  return added
}

// ── looking before approving: what a routine would do, and what is wrong with it ────────────────────────────────────────────────────
const CALL = /\bzod\.([a-z_][a-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)/g

/** What the person sees before approving a routine's code: events, commands, tools, and every zod call its code makes. */
export function describeFolder(name, reg = registry) {
  const m = readFolder(name)
  if (!m) throw new Error(`there is no routine ${name}`)
  const code = ['hooks.js', 'run.js'].map((f) => [f, sourceOf(name, f)]).filter(([, t]) => t != null)
  const calls = [...new Set(code.flatMap(([, t]) => [...t.matchAll(CALL)].map((x) => `${x[1]}.${x[2]}`)))].sort()
  return {
    name,
    title: m.title,
    when: m.when,
    off: m.off,
    hooks: m.hooks,
    commands: m.commands,
    tools: m.tools,
    files: files(name),
    code: code.map(([f]) => f),
    calls: calls.map((id) => ({ id, risk: reg.get(id)?.risk || 'unknown' })),
    approved: isApproved(name),
    hash: folderHash(name).slice(0, 12),
    runsReadOnly: true,
    problems: validateFolder(name, reg),
  }
}

const missingCode = (m, hooksJs) => {
  const bad = []
  const names = m.hooks.length || m.commands.length || m.tools.length
  if (names && hooksJs == null) bad.push('the header names hooks, commands or tools but there is no hooks.js')
  if (hooksJs != null && !names)
    bad.push(
      'hooks.js never runs: list its events under hooks:, its commands under commands: or its tools under tools:',
    )
  if (m.commands.length && !m.hooks.includes('command.run')) bad.push('commands: needs command.run under hooks:')
  if (m.tools.length && !m.hooks.includes('tool.run')) bad.push('tools: needs tool.run under hooks:')
  return bad
}

const unknownCalls = (name, hooksJs, reg) => {
  if (!reg.list().length) return [] // a registry that is not built yet cannot say what is missing
  const found = [
    ['hooks.js', hooksJs],
    ['run.js', sourceOf(name, 'run.js')],
  ]
  return found.flatMap(([f, t]) =>
    [...(t || '').matchAll(CALL)]
      .filter((x) => !reg.get(`${x[1]}.${x[2]}`))
      .map((x) => `${f} calls zod.${x[1]}.${x[2]}, which does not exist here`),
  )
}

/** What is wrong with a routine, in plain words (an empty list means nothing). */
export function validateFolder(name, reg = registry) {
  const m = readFolder(name)
  if (!m) return [`there is no routine ${name}`]
  const hooksJs = sourceOf(name, 'hooks.js')
  const unknown = m.hooks
    .filter((ev) => !EVENTS.includes(ev))
    .map((ev) => `unknown event "${ev}" (known: ${EVENTS.join(', ')})`)
  return [...new Set([...unknown, ...missingCode(m, hooksJs), ...unknownCalls(name, hooksJs, reg)])]
}

// ── tests: tests.json is a list of cases { event, e, expect } run against hooks.js, no model and no session ─────────────────────
export async function testFolder(name, reg = registry) {
  let cases
  try {
    cases = JSON.parse(sourceOf(name, 'tests.json') ?? '[]')
  } catch {
    return { ok: false, results: [{ name: 'tests.json', ok: false, error: 'is not valid JSON' }] }
  }
  const results = []
  for (const [i, c] of (Array.isArray(cases) ? cases : []).slice(0, 50).entries()) {
    const label = clip(c?.name || `${c?.event || 'case'} #${i + 1}`, 80)
    const r = await execute(name, String(c?.event), c?.e ?? {}, { reg })
    const want = c?.expect && typeof c.expect === 'object' ? c.expect : {}
    const miss = r.ok
      ? Object.entries(want).filter(([k, v]) => {
          const got = r.result[k]
          return v === true
            ? !got
            : v === false
              ? !!got
              : typeof v === 'string'
                ? !String(got ?? '').includes(v)
                : JSON.stringify(got) !== JSON.stringify(v)
        })
      : [['run', r.error]]
    results.push({ name: label, ok: !miss.length, ...(miss.length ? { error: miss.map(([k]) => k).join(', ') } : {}) })
  }
  return { ok: results.every((r) => r.ok), results }
}

/** The routine folders as a window or an agent sees them: each with whether it is on, has code, and whether that is approved; and what they show. */
export const foldersView = () => ({
  routines: listFolders().map((m) => ({
    ...m,
    code: hasCode(m.name),
    approved: isApproved(m.name),
    broken: isBroken(m.name),
  })),
  safe: safeMode(),
  ui: readUi(),
})
