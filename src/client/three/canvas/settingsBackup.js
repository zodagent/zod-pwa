// Settings > Backup, as small as it can be: one button saves a backup file to this computer (a download), one button puts a backup file back.
// It is a FULL backup: every file the daemon keeps for Zod (chats, notes, routines, settings, your own pictures, everything but the downloaded model
// packs), this app's own look settings, and the model keys and tokens, in one readable JSON, zod-backup-<date>.json. It holds secrets: keep it private.
import { toast } from './chatActions.js'

const SKIP = /^cache\// // downloaded model packs: they are fetched again when wanted
const SECRETS = ['llmApiKey', 'decisionApiKey'] // the keys the daemon holds for the hub
const LOCAL = /^zod3\./ // this browser's own copies of the look (theme, wallpaper) and the like; never the pairing token of this device
const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16)
const api = (rel) => `/api/files/${rel.split('/').map(encodeURIComponent).join('/')}`

async function allFiles(dir = '') {
  const out = []
  const r = await (await fetch(dir ? `${api(dir)}/` : '/api/files/')).json()
  for (const e of r.entries || []) {
    const p = dir ? `${dir}/${e.name}` : e.name
    if (SKIP.test(`${p}/`)) continue
    if (e.dir) out.push(...(await allFiles(p)))
    else {
      const t = await fetch(api(p))
      if (t.ok) out.push([p, await t.text()])
    }
  }
  return out
}

/** What the daemon holds under a model key's name ('' when nothing). */
export const secretText = (name) => secretOf(name)

/** This browser's access token for the daemon ('' when it is not paired). */
export function accessToken() {
  try {
    const d = JSON.parse(localStorage.getItem('zod-browser:secrets') || '{}')?.daemon
    return String((typeof d === 'string' ? JSON.parse(d) : d)?.token || '')
  } catch {
    return ''
  }
}

/** Set a new daemon password (12 characters or more); the daemon says if it is not good. */
export async function setDaemonPassword(password) {
  try {
    const r = await (
      await fetch('/api/daemon/password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      })
    ).json()
    toast(
      r.ok === false ? r.error || 'The password was not changed.' : 'The daemon password is saved.',
      null,
      r.ok === false ? 'warning' : undefined,
    )
  } catch {
    toast('The password could not be saved. Is the daemon running?', null, 'danger')
  }
}

const secretOf = async (name) => {
  try {
    return String((await (await fetch(`/api/daemon/hub/secret?name=${name}`)).json()).value || '')
  } catch {
    return ''
  }
}

/** Save a full backup to a file on this computer. */
export async function downloadBackup() {
  try {
    toast('Preparing the backup…')
    const files = Object.fromEntries(await allFiles())
    const secrets = {}
    for (const k of SECRETS) {
      const v = await secretOf(k)
      if (v) secrets[k] = v
    }
    const local = {}
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (LOCAL.test(k)) local[k] = localStorage.getItem(k)
    }
    const body = JSON.stringify({ app: 'zod', full: true, made: new Date().toISOString(), files, secrets, local })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([body], { type: 'application/json' }))
    a.download = `zod-backup-${stamp()}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
    toast(
      `Full backup saved: ${Object.keys(files).length} files, ${Object.keys(secrets).length} keys. Keep it private.`,
    )
  } catch {
    toast('The backup could not be made. Is the daemon running?', null, 'danger')
  }
}

/** Choose a backup file and put everything in it back: files, keys and this app's look. */
export function restoreBackup() {
  const pick = document.createElement('input')
  pick.type = 'file'
  pick.accept = '.json,application/json'
  pick.onchange = async () => {
    const f = pick.files?.[0]
    if (!f) return
    try {
      const doc = JSON.parse(await f.text())
      if (doc?.app !== 'zod' || typeof doc.files !== 'object')
        return toast('That is not a Zod backup file.', null, 'warning')
      let n = 0
      for (const [path, text] of Object.entries(doc.files)) {
        if (typeof text !== 'string' || /(^|\/)\.\.(\/|$)/.test(path) || SKIP.test(path)) continue
        const r = await fetch(api(path), { method: 'PUT', body: text })
        if (r.ok) n++
      }
      for (const [name, value] of Object.entries(doc.secrets || {}))
        if (SECRETS.includes(name) && typeof value === 'string')
          await fetch('/api/daemon/hub/secret', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name, value }),
          })
      for (const [k, v] of Object.entries(doc.local || {}))
        if (LOCAL.test(k) && typeof v === 'string') localStorage.setItem(k, v)
      toast(`Restored ${n} files and ${Object.keys(doc.secrets || {}).length} keys. Reloading…`)
      setTimeout(() => location.reload(), 1200)
    } catch {
      toast('That file could not be read.', null, 'danger')
    }
  }
  pick.click()
}
