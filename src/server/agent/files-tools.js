// ── files_list, files_read, files_write: the model's hands on the data folder ────────────────────────────────────────────────────────────
// The same rules as the files API (hub/files-api.js): workspace/ and state/ can be read, only workspace/ can be written, never private/,
// no path climbs out. `routines/` is the one virtual folder: the routines that ship with Zod and the owner's own (core/routine-files.js), the
// owner's file replacing a shipped one of the same name. A write is a change, so it asks first like any other.
import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs'
import { defineTool, Type } from '../../engine/define.js'
import { PERSON_ONLY_SETTINGS } from '../../shared/person-only.js'
import { ROUTINE_ID } from '../../shared/routine.js'
import { settingsProblem } from '../../shared/settings-catalog.js'
import { dataFolder } from '../core/data-root.js'
import { listRoutineFiles, ownerDir, readRoutineFile } from '../core/routine-files.js'
import { isSecret } from '../core/secrets.js'
import { confine, listDir, writeWhole } from '../hub/files-api.js'

const text = (value, isError = false) => ({
  output: [{ type: /** @type {const} */ ('text'), text: typeof value === 'string' ? value : JSON.stringify(value) }],
  isError,
})
const MAX_READ = 40_000

// 'routines', 'routines/name.js' -> the routine's name ('' for the folder), or null when the path is not under routines/
const routinePath = (path) => {
  const parts = String(path ?? '')
    .split('/')
    .filter(Boolean)
  if (parts[0] !== 'routines') return null
  if (parts.length === 1) return ''
  const name = parts.length === 2 ? parts[1].replace(/\.js$/, '') : null
  if (!name || !ROUTINE_ID.test(name))
    throw new Error('routines are routines/<name>.js (lower case letters, digits, - and _)')
  return name
}

// programs in other languages that sit beside the routines (workspace/routines/x.py, x.sh): read them as workspace/routines/<file>, run them with terminal_run
export const otherPrograms = (own) => {
  if (!existsSync(own)) return []
  return readdirSync(own)
    .filter(
      (f) => !f.startsWith('.') && !f.endsWith('.js') && f !== 'README.md' && !lstatSync(`${own}/${f}`).isDirectory(),
    )
    .sort()
    .map((f) => ({
      name: f,
      what:
        /^(?:#!.*\n)?(?:#|\/\/|--)\s*(.+)$/m.exec(readFileSync(`${own}/${f}`, 'utf8').slice(0, 2000))?.[1]?.trim() ??
        '',
      own: true,
      run: `terminal_run (a program: read it as workspace/routines/${f})`,
    }))
}

export const filesList = (path = '', base = dataFolder(), own = ownerDir()) => {
  const script = routinePath(path)
  if (script === '')
    return [
      ...listRoutineFiles(own).map((s) => ({ name: `${s.name}.js`, what: s.doc, own: s.own })),
      ...otherPrograms(own),
    ]
  if (script) throw new Error('that is a routine, not a folder: read it with files_read')
  const parts = String(path ?? '')
    .split('/')
    .filter(Boolean)
  if (!parts.length)
    return [
      {
        name: 'workspace/',
        what: 'routines, runs, notifications, settings.json (you can change these)',
      },
      { name: 'chats/', what: 'every conversation, one readable file each (read only: the app keeps them)' },
      { name: 'routines/', what: 'every routine, the ones that ship with Zod too: one JavaScript function per file' },
      { name: 'state/', what: "the app's own bookkeeping (read only)" },
    ]
  return listDir(confine(path, base, false).full).map((e) => ({ name: e.dir ? `${e.name}/` : e.name, size: e.size }))
}

export const filesRead = (path, start = 0, base = dataFolder(), own = ownerDir()) => {
  const script = routinePath(path)
  let content
  if (script) {
    const s = readRoutineFile(script, own)
    if (!s) throw new Error(`no routine "${script}"; files_list routines shows them`)
    content = s.source
  } else {
    const { full } = confine(path, base, false)
    if (lstatSync(full).isDirectory()) throw new Error('that is a folder: use files_list')
    content = readFileSync(full, 'utf8')
  }
  const from = Math.max(0, Number(start) || 0)
  const part = content.slice(from, from + MAX_READ)
  return {
    path,
    size: content.length,
    start: from,
    content: part,
    ...(from + MAX_READ < content.length ? { next: from + MAX_READ } : {}),
  }
}

export const filesWrite = (path, content, base = dataFolder(), own = ownerDir()) => {
  const script = routinePath(path)
  if (script === '') throw new Error('write routines/<name>.js')
  if (script) {
    writeWhole(`${own}/${script}.js`, String(content))
    return { written: `routines/${script}.js`, size: String(content).length }
  }
  const { full, parts } = confine(path, base, true)
  if (parts.length < 2) throw new Error('write a file inside workspace/, not the folder itself')
  // the model may change a setting (the theme, a font), but not the ones that give it powers (shared/person-only.js) or a secret: those are the person's
  if (parts.length === 2 && parts[1] === 'settings.json') {
    let next
    try {
      next = JSON.parse(String(content))
    } catch {
      throw new Error('settings.json must be one JSON object')
    }
    if (!next || typeof next !== 'object' || Array.isArray(next))
      throw new Error('settings.json must be one JSON object')
    let now = {}
    try {
      now = JSON.parse(readFileSync(full, 'utf8'))
    } catch {}
    for (const k of new Set([...Object.keys(now), ...Object.keys(next)]))
      if (JSON.stringify(now[k]) !== JSON.stringify(next[k]) && (PERSON_ONLY_SETTINGS.has(k) || isSecret(k, next[k])))
        throw new Error(`${k} is changed by the person, in Settings, not by the model`)
    const problem = settingsProblem(next) // a value the page cannot take is refused with what it can take, so the writer corrects itself
    if (problem) throw new Error(problem)
  }
  writeWhole(full, String(content))
  return { written: parts.join('/'), size: String(content).length }
}

const run = (fn) => {
  try {
    return text(fn())
  } catch (e) {
    return text({ error: String(e?.message || e) }, true)
  }
}

export const filesTools = () => [
  defineTool({
    name: 'files_list',
    replay: 'safe',
    description:
      'List a folder of the data folder: workspace/ (routines, runs, settings), chats/ (every conversation, read only), routines/ (every routine, shipped ones too: the first line says when it runs and what it does) and state/. No path lists the top.',
    parameters: Type.Object({ path: Type.Optional(Type.String()) }),
    async execute({ path }) {
      return run(() => filesList(path))
    },
  }),
  defineTool({
    name: 'files_read',
    replay: 'safe',
    description: 'Read a file of the data folder (or routines/<name>.js). Long files come in parts: pass start.',
    parameters: Type.Object({ path: Type.String(), start: Type.Optional(Type.Number()) }),
    async execute({ path, start }) {
      return run(() => filesRead(path, start))
    },
  }),
  defineTool({
    name: 'files_write',
    description:
      'Write a whole file inside workspace/ (a routine) or routines/<name>.js. It asks first. A routine is workspace/routines/<id>.js whose first line is `// <when> — <what it does>`.',
    parameters: Type.Object({ path: Type.String(), content: Type.String() }),
    async execute({ path, content }) {
      return run(() => filesWrite(path, content))
    },
  }),
]
