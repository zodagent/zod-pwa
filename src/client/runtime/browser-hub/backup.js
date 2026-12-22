// Backup of what the browser keeps (chats, notes, routines, settings) into a folder the person chooses on their computer, and restore from it. The browser
// cannot write to the disk, so the Zod daemon does it (its file tools): without a paired daemon this says so and does nothing. A backup is one readable JSON
// file, zod-backup-<date>.json; keys and tokens are never in the store, and a file that holds something key-shaped is left out.
import { redact } from '../../../shared/redact.js'

const NEEDS_DAEMON =
  'Backup needs the Zod daemon on your computer: it writes the files. Install it from https://www.zodagent.com/resources/download and pair it in Settings.'
const SKIP = /^(cache|wallpapers|journal)\//
const NAME = /^zod-backup-.*\.json$/
const MAX_READ = 16 * 1024 * 1024
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16)

async function allFiles(files, dir = '') {
  const out = []
  for (const e of await files.list(dir)) {
    const p = dir ? `${dir}/${e.name}` : e.name
    if (e.dir) out.push(...(await allFiles(files, p)))
    else if (!SKIP.test(p)) out.push([p, await files.read(p)])
  }
  return out
}

export function createBackup({ files, link, getSettings, onRestored }) {
  const folderOf = (given) => String(given || getSettings().backupFolder || '').trim()
  const noFolder = { ok: false, error: 'Choose a folder first (for example ~/Zod backup).' }

  /** { ok, paired, folder, last } where `last` is the newest backup file in the folder, if any. */
  async function status(given) {
    const folder = folderOf(given)
    if (!link.paired()) return { ok: true, paired: false, folder, error: NEEDS_DAEMON }
    if (!folder) return { ok: true, paired: true, folder: '', last: '' }
    return { ok: true, paired: true, folder, last: await newest(folder) }
  }

  /** The newest backup file name in a folder, or ''. */
  async function newest(folder) {
    const r = await link.call('fs_list', { path: folder })
    if (!r.ok) return ''
    try {
      const names = (JSON.parse(r.text).entries || [])
        .filter((e) => e.type === 'file' && NAME.test(e.name))
        .map((e) => e.name)
      return names.sort().at(-1) || ''
    } catch {
      return ''
    }
  }

  async function run(given) {
    if (!link.paired()) return { ok: false, error: NEEDS_DAEMON }
    const folder = folderOf(given)
    if (!folder) return noFolder
    const all = await allFiles(files)
    const kept = all.filter(([, t]) => redact(t) === t) // a file holding a key never leaves the browser
    const name = `zod-backup-${stamp()}.json`
    const body = JSON.stringify({ app: 'zod', made: new Date().toISOString(), files: Object.fromEntries(kept) })
    const r = await link.call('fs_write', {
      path: `${folder.replace(/[\\/]+$/, '')}/${name}`,
      content: body,
      createDirs: true,
    })
    if (!r.ok) return { ok: false, error: `could not write the backup: ${String(r.text).slice(0, 160)}` }
    return { ok: true, file: name, files: kept.length, skipped: all.length - kept.length, bytes: body.length }
  }

  /** The backup document in a folder's newest backup file: { doc, name } or { error }. */
  async function readNewest(folder) {
    const name = await newest(folder)
    if (!name) return { error: `no Zod backup in ${folder}` }
    const r = await link.call('fs_read', { path: `${folder.replace(/[\\/]+$/, '')}/${name}`, limit: MAX_READ })
    if (!r.ok) return { error: `could not read ${name}: ${String(r.text).slice(0, 160)}` }
    try {
      const j = JSON.parse(r.text)
      const doc = typeof j.content === 'string' ? JSON.parse(j.content) : j
      if (doc?.app === 'zod' && typeof doc.files === 'object') return { doc, name }
    } catch {}
    return { error: `${name} is not a Zod backup` }
  }

  async function restore(given) {
    if (!link.paired()) return { ok: false, error: NEEDS_DAEMON }
    const folder = folderOf(given)
    if (!folder) return noFolder
    const got = await readNewest(folder)
    if (got.error) return { ok: false, error: got.error }
    let n = 0
    for (const [path, text] of Object.entries(got.doc.files)) {
      if (typeof text !== 'string' || /(^|\/)\.\.(\/|$)/.test(path) || SKIP.test(path)) continue
      await files.write(path, text)
      n++
    }
    await onRestored?.()
    return { ok: true, file: got.name, files: n, made: got.doc.made }
  }

  /** The hub's answer to /api/backup[/run|/restore]. */
  async function route(path, body) {
    if (path === '/api/backup/run') return run(body?.folder)
    if (path === '/api/backup/restore') return restore(body?.folder)
    return status(body?.folder)
  }
  return { route, status, run, restore }
}
