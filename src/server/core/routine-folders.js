// ── A routine that is a folder: everything a routine can do, in one place ─────────────────────────────────────────────────────────────
// A routine is one file (routines/<id>.js, see schedules/routines.js) or one folder, routines/<id>/. A folder holds whatever the routine needs:
//   CONTEXT.md   a header between --- lines, then plain words:
//                  name:      what the person sees            runs:      when it runs by itself (weekdays 09:00, by hand, ...)
//                  when:      when it fits (one line)          off:       tools turned off while it is on (it can only narrow)
//                  hooks:     events hooks.js handles          commands:  slash commands hooks.js answers      tools: tools it gives the model
//   run.js       the routine itself: a script body (it has `zod` and `input`, and returns its answer), planned first like every routine
//   hooks.js     reacts to events (prompt.submit, tool.call, ...), read-only
//   tests.json   cases for hooks.js
// While a routine is on (no routines/<id>.off beside it) its words are added to what the model is told and its hooks react, and any number can be on at
// once. Code never runs until the person approves it, bound to the exact files (a hash kept outside the data folder): change one byte and it asks again.
// Safe mode (one switch) turns every routine's powers off. Every change goes through saveFolder / removeFolder / setOn / undoFolder: each takes a
// snapshot first (state/routines/snapshots/<id>/) and writes one readable line to state/routines/log/<id>.log, so any change can be undone and read back.
// An extension (zod/extensions.js) is a routine folder with a run.js. Contract: [[CONTRACT]].

import { createHash } from 'node:crypto'
import { fromFrontmatter } from '../../shared/frontmatter.js'
import { parseSchedule } from '../../shared/schedule.js'
import { decisionPath, statePath } from './data-root.js'
import { appendLine, listFiles, readJson, readText, removeFile, withLock, writeAtomic, writeJson } from './files.js'
import * as workspace from './workspace.js'

const DIR = 'routines'
const NAME = /^[a-z][a-z0-9_-]{0,40}$/
const MAX_FILE = 8 * 1024 // the words of a routine are a page, not a book
const MAX_PROMPT = 4000 // what reaches the model from all the routines that are on together, whatever the files hold
const KEEP = 10 // snapshots kept per routine
const MAX_CODE = 16 * 1024
/** The only files a routine folder may hold at its top level (anything else, such as output/, is left alone and never run). */
const FOLDER_FILES = ['CONTEXT.md', 'hooks.js', 'run.js', 'tests.json']
export const EVENTS = [
  'prompt.submit',
  'command.run',
  'tool.call',
  'tool.run',
  'turn.complete',
  'routine.done',
  'ui.panel',
]

const here = (name) => `${DIR}/${name}`
const fileOf = (name) => `${here(name)}/CONTEXT.md`
const offFile = (name) => `${DIR}/${name}.off`
const snapDir = (name) => statePath('routines', 'snapshots', name)
const logFile = (name) => statePath('routines', 'log', `${name}.log`)

const checkName = (name) => {
  if (!NAME.test(String(name)))
    throw new Error('a routine folder name is lower-case letters, digits, - or _, starting with a letter')
  return String(name)
}

const log = (name, by, what) => appendLine(logFile(name), `${new Date().toISOString()} ${by || 'person'} ${what}`)

const words = (v, ok) =>
  (Array.isArray(v) ? v : String(v ?? '').split(/[,\s]+/))
    .map((x) => String(x).trim())
    .filter((x) => ok.test(x))
    .slice(0, 30)

/** The tool names a header's `off` line lists: "a, b" or a JSON list. */
const offList = (v) =>
  (Array.isArray(v) ? v : String(v ?? '').split(/[,\s]+/))
    .map((s) => String(s).trim())
    .filter((s) => /^[A-Za-z0-9_.:-]{1,80}$/.test(s))
    .slice(0, 50)

function parse(name, text) {
  const { data, body } = fromFrontmatter(text)
  const runs = String(data.runs || '')
    .trim()
    .slice(0, 80)
  return {
    name,
    title: String(data.name || name).slice(0, 80),
    when: String(data.when || '').slice(0, 300),
    runs, // when it runs by itself ('' = by hand)
    schedule: runs ? parseSchedule(runs) || null : null,
    off: offList(data.off),
    hooks: words(data.hooks, /^[a-z]+(\.[a-z]+)+$/), // the events hooks.js handles
    commands: words(data.commands, /^[a-z][a-z0-9_-]{0,30}$/), // slash commands hooks.js answers
    tools: words(data.tools, /^[a-z][a-z0-9_]{0,30}$/), // tools the model may call, answered by hooks.js
    body,
  }
}

/** Whether a routine folder exists (a folder with a CONTEXT.md). */
export const isFolder = (name) => NAME.test(String(name)) && workspace.read(fileOf(name)) != null

/** Every routine folder: name, title, when, runs, off, hooks, commands, tools, and whether it is on. */
export function listFolders() {
  return workspace
    .list(DIR)
    .filter((n) => NAME.test(n))
    .sort() // name order: an event goes through the routines in this order
    .map((n) => ({ n, text: workspace.read(fileOf(n)) }))
    .filter((m) => m.text != null)
    .map(({ n, text }) => {
      const { body: _, ...folder } = parse(n, text)
      return { ...folder, on: isOn(n) }
    })
}

export function readFolder(name) {
  const text = workspace.read(fileOf(checkName(name)))
  return text == null ? null : { ...parse(name, text), text, on: isOn(name) }
}

/** On = there is no routines/<name>.off beside it (the same switch a routine file has). */
export const isOn = (name) => workspace.read(offFile(name)) == null

// ── safe mode: one switch that turns every routine's powers off, so a broken one can never lock the person out ──────────────────────
const safeFile = () => statePath('routines', 'safe.json')
export const safeMode = () => process.env.ZOD_SAFE_MODE === '1' || readJson(safeFile(), {})?.on === true
export function setSafeMode(on, { by } = {}) {
  writeJson(safeFile(), { on: on === true })
  log('safe-mode', by, on ? 'safe mode on: routines have no powers' : 'safe mode off')
  return { safe: safeMode() }
}

// ── code: what a routine runs, and the person's approval of exactly those files ───────────────────────────────────────────────────
const isCode = (f) => f === 'hooks.js' || f === 'run.js'
export const files = (name) => workspace.list(here(name)).filter((n) => !n.startsWith('.'))
const held = (name) => files(checkName(name)).filter((f) => FOLDER_FILES.includes(f))
export const hasCode = (name) => held(name).some(isCode)
/** One hash over every file a routine holds: the approval is for these bytes and no others. */
export function folderHash(name) {
  const h = createHash('sha256')
  for (const f of held(name).sort()) h.update(`${f}\0${workspace.read(`${here(name)}/${f}`) ?? ''}\0`)
  return h.digest('hex')
}
// the approval is the person's and lives outside the data folder: a backup never takes it and a restore can never approve one
const approvalFile = (name) => decisionPath('approvals', 'routine-folders', `${name}.txt`)
export const isApproved = (name) => !hasCode(name) || (readText(approvalFile(name)) || '').trim() === folderHash(name)
export function approveFolder(name, { by } = {}) {
  checkName(name)
  if (!readFolder(name)) throw new Error(`there is no routine ${name}`)
  writeAtomic(approvalFile(name), `${folderHash(name)}\n`, 0o600)
  log(name, by, 'code approved')
  return { approved: name }
}

// a routine whose hooks failed three times in a row is unloaded (its words stay) until it is switched on again
const brokenFile = () => statePath('routines', 'broken.json')
export const isBroken = (name) => readJson(brokenFile(), {})?.[name] === true
export function markBroken(name, why) {
  writeJson(brokenFile(), { ...(readJson(brokenFile(), {}) || {}), [name]: true })
  log(name, 'zod', `code unloaded: ${why}`)
}

/** The routine folders whose powers apply now: on, not in safe mode, and (when they hold code) approved. Words alone need no approval. */
export const onFolders = () => {
  if (safeMode()) return []
  return listFolders()
    .filter((f) => f.on)
    .map((f) => readFolder(f.name))
    .filter(Boolean)
}

/** What the model is told: the words of every routine that is on, capped. Empty when none is on. */
export function activeText() {
  const text = onFolders()
    .filter((f) => f.body.trim())
    .map((f) => `Routine: ${f.title}\n${f.body}`)
    .join('\n\n')
  return text.slice(0, MAX_PROMPT)
}

/** The tools the routines that are on turn off. They can only narrow what Zod may do, never widen it. */
export const activeOff = () => new Set(onFolders().flatMap((f) => f.off))

// ── snapshots: what a routine's folder held before a change, so a change can be undone ──────────────────────────────────────────
const snapshot = (name) => withLock('routine-folders', () => takeSnapshot(name), `snapshotting routine ${name}`)
function takeSnapshot(name) {
  const heldFiles = {}
  for (const f of files(name)) {
    const text = workspace.read(`${here(name)}/${f}`)
    if (text != null) heldFiles[f] = text
  }
  // numbered, not timestamped: two changes in one millisecond must still be in order
  const last = listFiles(snapDir(name)).sort().at(-1)
  const next = String(Number.parseInt(last || '0', 10) + 1).padStart(6, '0')
  writeJson(`${snapDir(name)}/${next}.json`, {
    existed: Object.keys(heldFiles).length > 0,
    files: heldFiles,
    at: Date.now(),
  })
  for (const old of listFiles(snapDir(name)).sort().slice(0, -KEEP)) removeFile(`${snapDir(name)}/${old}`)
}

/** Put the routine's folder back as it was before the latest change. Returns what happened. */
export function undoFolder(name, { by } = {}) {
  checkName(name)
  const last = listFiles(snapDir(name)).sort().at(-1)
  if (!last) throw new Error(`there is nothing to undo for ${name}`)
  const snap = readJson(`${snapDir(name)}/${last}`, null)
  if (!snap) throw new Error(`the snapshot of ${name} cannot be read`)
  workspace.remove(here(name))
  for (const [f, text] of Object.entries(snap.files || {})) workspace.write(`${here(name)}/${f}`, text)
  removeFile(`${snapDir(name)}/${last}`)
  log(name, by, snap.existed ? 'undo: restored the earlier version' : 'undo: removed the routine (it was new)')
  return { restored: snap.existed, name }
}

/** Write one of a routine's files (CONTEXT.md by default; hooks.js or run.js hold code). Takes a snapshot first. Code needs the person's approval again. */
export function saveFolder(name, text, { by, file = 'CONTEXT.md' } = {}) {
  checkName(name)
  if (!FOLDER_FILES.includes(file)) throw new Error(`a routine folder holds ${FOLDER_FILES.join(', ')}, not ${file}`)
  if (
    workspace.read(`${DIR}/${name}.js`) != null ||
    ['py', 'sh', 'ts'].some((e) => workspace.read(`${DIR}/${name}.${e}`) != null)
  )
    throw new Error(`there is already a routine file called ${name}: use another name`)
  const t = String(text ?? '')
  if (!t.trim()) throw new Error('a routine needs some words')
  const max = isCode(file) ? MAX_CODE : MAX_FILE
  if (Buffer.byteLength(t) > max) throw new Error(`${file} is at most ${max / 1024} KB: keep it small`)
  if (isCode(file)) syntaxCheck(t, file)
  if (file !== 'CONTEXT.md' && !readFolder(name)) throw new Error(`save ${name}'s CONTEXT.md first`)
  if (file === 'CONTEXT.md') {
    const { data } = fromFrontmatter(t)
    if (data.runs && !parseSchedule(String(data.runs)))
      throw new Error(`"${data.runs}" is not a schedule (try: weekdays 09:00, daily 08:00, every 15 min, by hand)`)
  }
  snapshot(name)
  workspace.write(`${here(name)}/${file}`, t.endsWith('\n') ? t : `${t}\n`)
  log(
    name,
    by,
    `${isCode(file) ? `${file} saved` : 'saved'} (${Buffer.byteLength(t)} bytes)${isCode(file) ? ': needs approval again' : ''}`,
  )
  return readFolder(name)
}

/** Refuse code that does not even parse (it is only parsed here, never run). */
export function syntaxCheck(source, file) {
  try {
    // hooks.js is one function expression; run.js is a script body (it has `zod` and `input`, and returns its answer), like every routine.
    // Parse, do not merely compile: under Bun `new vm.Script` constructs without checking (shared/routine.js does the same scan).
    new Bun.Transpiler({ loader: 'js' }).scan(
      file === 'run.js' ? `(async function (zod, input) {\n${source}\n})` : `(${source.trim().replace(/;\s*$/, '')}\n)`,
    )
  } catch (e) {
    throw new Error(`that code does not parse: ${String(e?.message || e).slice(0, 200)}`)
  }
}

/** Remove a routine's folder (snapshot first, so undoFolder brings it back). */
export function removeFolder(name, { by } = {}) {
  checkName(name)
  if (!readFolder(name)) throw new Error(`there is no routine ${name}`)
  snapshot(name)
  workspace.remove(here(name))
  workspace.remove(offFile(name))
  removeFile(approvalFile(name))
  log(name, by, 'removed')
  return { removed: name }
}

/** Turn a routine on or off. Turning on code the person has not approved is refused. */
export function setOn(name, on, { by } = {}) {
  checkName(name)
  if (!readFolder(name)) throw new Error(`there is no routine ${name}`)
  if (on) {
    if (!isApproved(name)) throw new Error(`the routine ${name} runs code the person has not approved yet`)
    workspace.remove(offFile(name))
    if (isBroken(name)) writeJson(brokenFile(), { ...(readJson(brokenFile(), {}) || {}), [name]: false })
  } else workspace.write(offFile(name), '')
  log(name, by, on ? 'turned on' : 'turned off')
  return { name, on: isOn(name) }
}

/** The log of one routine, newest last (the last `n` lines). */
export const folderLog = (name, n = 50) => {
  const t = readText(logFile(checkName(name)))
  return t ? t.split('\n').filter(Boolean).slice(-n) : []
}
