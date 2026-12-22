// Extensions are routines: one sandboxed program each, kept as routines/<id>/run.js (with a CONTEXT.md that names it), registered as the
// capability code.<id>. Whoever saves one (the person in the canvas, or Zod itself through zod.extend) goes through here, so the store,
// the registry and every open window agree: `patch` tells the windows the list changed. A change is snapshotted and logged like any
// other change to a routine, and undone with zod.routines.undo.

import { registry } from '../server/capability/bridge.js'
import { listFolders, readFolder, saveFolder, syntaxCheck } from '../server/core/routine-folders.js'
import * as workspace from '../server/core/workspace.js'
import { fromFrontmatter, toFrontmatter } from '../shared/frontmatter.js'
import { sandboxHost } from './sandbox.js'

const ID = /^[a-z][a-z0-9_]*$/
const sourceOf = (id) => workspace.read(`routines/${id}/run.js`)

const asExtension = (m) => {
  const source = sourceOf(m.name)
  if (source == null) return null
  const { data } = fromFrontmatter(readFolder(m.name)?.text)
  return {
    id: m.name,
    name: String(data.name || m.name).slice(0, 80),
    desc: String(data.desc || '').slice(0, 300),
    by: String(data.by || 'you').slice(0, 60),
    ver: String(data.ver || '0.1.0').slice(0, 20),
    perms: Array.isArray(data.perms) ? data.perms.map(String).slice(0, 20) : [],
    source,
    rev: Number(data.rev) || 1,
    at: workspace.mtime(`routines/${m.name}/run.js`),
  }
}

export const listExtensions = () =>
  listFolders()
    .filter((m) => ID.test(m.name))
    .map(asExtension)
    .filter(Boolean)
    .sort((a, b) => (a.at || 0) - (b.at || 0))

const compile = (id, source) =>
  sandboxHost(registry, { ask: () => false, source: 'extension' }).compile(String(source || ''), null, `code.${id}`)

/** Put every saved extension into this process's registry (each thread has its own). Safe to call again. */
export function registerSaved() {
  for (const e of listExtensions())
    try {
      if (!registry.get(`code.${e.id}`)) compile(e.id, e.source)
    } catch {
      /* a saved program that no longer compiles is listed but not callable */
    }
}

/** @param {{ id: string, source: string, name?: string, desc?: string, by?: string, ver?: string, perms?: string[] }} meta */
export function saveExtension(meta, { patch } = {}) {
  const id = String(meta?.id || '')
  if (!ID.test(id)) throw new Error('extension ids are lower_snake_case')
  syntaxCheck(String(meta.source), 'run.js') // before anything is registered or written: a program that does not parse leaves no routine behind
  compile(id, meta.source)
  const old = listExtensions().find((e) => e.id === id)
  const was = readFolder(id)
  const kept = was ? fromFrontmatter(was.text) : { data: {}, body: '' }
  const entry = {
    id,
    name: String(meta.name || old?.name || id).slice(0, 80),
    desc: String(meta.desc ?? old?.desc ?? '').slice(0, 300),
    by: String(meta.by || old?.by || 'you').slice(0, 60),
    ver: String(meta.ver || old?.ver || '0.1.0').slice(0, 20),
    perms: Array.isArray(meta.perms) ? meta.perms.map(String).slice(0, 20) : old?.perms || [],
    source: String(meta.source),
    rev: (old?.rev || 0) + 1,
  }
  // the routine's own header keeps whatever it already says (a routine with hooks stays one); the extension adds its name and bookkeeping
  const { name, desc, by, ver, perms, rev } = entry
  saveFolder(id, toFrontmatter({ ...kept.data, name, desc, by, ver, perms, rev }, kept.body || desc || name), { by })
  saveFolder(id, entry.source, { by, file: 'run.js' })
  const saved = { ...entry, at: workspace.mtime(`routines/${id}/run.js`) }
  patch?.({ extensions: listExtensions() })
  return saved
}

/** Run one by id: a call to code.<id>, which still goes through the person's off/ask/allow. */
export const callExtension = (id, input) =>
  registry.call(`code.${id}`, input || {}, { source: 'extension', ask: () => false })
