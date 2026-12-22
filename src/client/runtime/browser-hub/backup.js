// Git backup of what the browser keeps (chats, routines, settings): written by the Zod daemon into a folder on the person's computer and pushed with the Git
// that is already signed in there (gh auth login, an SSH key). The page never sees a password. Without the daemon there is no Git, and it says so.
import { redact } from '../../../shared/redact.js'

const DIR = '~/zod-backup'
const REPO = 'zod-backup-repo'
const SKIP = /^(cache|wallpapers)\//
const NEEDS_DAEMON =
  'Git backup needs the Zod daemon on a computer: it runs Git and keeps the folder. Install it from the download page and pair it in Settings.'
const quote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`

/** Every file the store holds, as [path, text]. */
async function allFiles(files, dir = '') {
  const out = []
  for (const e of await files.list(dir)) {
    const p = dir ? `${dir}/${e.name}` : e.name
    if (e.dir) out.push(...(await allFiles(files, p)))
    else if (!SKIP.test(p)) out.push([p, await files.read(p)])
  }
  return out
}

export function createBackup({ files, link }) {
  /** One shell command in the backup folder: { ok, code, out }. */
  async function sh(command, cwd = DIR) {
    const r = await link.call('shell_run', { command, cwd, timeoutSec: 120 })
    let j = null
    try {
      j = JSON.parse(r.text)
    } catch {}
    const code = j?.exitCode ?? (r.ok ? 0 : 1)
    return { ok: r.ok && code === 0, code, out: String(j ? `${j.stdout || ''}${j.stderr || ''}` : r.text).trim() }
  }
  const ready = () => link.paired()
  const state = { lastBackupAt: '', lastError: '' }

  async function status() {
    if (!ready()) return { ok: true, linked: false, gh: false, repoName: REPO, error: NEEDS_DAEMON }
    const [gh, who, remote] = await Promise.all([
      sh('gh --version', '~'),
      sh('gh api user --jq .login', '~'),
      sh('git remote get-url origin'),
    ])
    const url = remote.ok ? remote.out : ''
    let remoteAt = ''
    let remoteHasBackup = false
    if (url) {
      const head = await sh('git ls-remote origin HEAD')
      remoteHasBackup = head.ok && /\bHEAD\b/.test(head.out)
      if (remoteHasBackup) {
        await sh('git fetch -q origin')
        const at = await sh('git log -1 --format=%cI FETCH_HEAD')
        remoteAt = at.ok ? at.out : ''
      }
    }
    return {
      ok: true,
      linked: !!url,
      gh: gh.ok,
      ghUser: who.ok ? who.out : '',
      repoName: REPO,
      remote: url,
      remoteHasBackup,
      remoteAt,
      remoteNewer: !!remoteAt && !!state.lastBackupAt && remoteAt > state.lastBackupAt,
      lastBackupAt: state.lastBackupAt,
      auto: { lastError: state.lastError, lastAt: state.lastBackupAt },
    }
  }

  /** @param {{ create?: boolean, url?: string }} [o] */
  async function linkRepo({ create, url } = {}) {
    if (!ready()) return { ok: false, error: NEEDS_DAEMON }
    await link.call('fs_mkdir', { path: DIR })
    if (!(await sh('git init -b main')).ok && !(await sh('git init')).ok)
      return { ok: false, error: 'git is not installed on that computer.' }
    if (create) {
      const r = await sh(`gh repo create ${REPO} --private --source . --remote origin`)
      return r.ok ? { ok: true } : { ok: false, error: r.out.slice(0, 300) }
    }
    const addr = String(url || '').trim()
    if (!/^(https:\/\/|git@|ssh:\/\/)/.test(addr))
      return { ok: false, error: 'Paste the repository address (https://… or git@…).' }
    await sh('git remote remove origin')
    const r = await sh(`git remote add origin ${quote(addr)}`)
    return r.ok ? { ok: true } : { ok: false, error: r.out.slice(0, 300) }
  }

  async function push() {
    if (!ready()) return { ok: false, error: NEEDS_DAEMON }
    const list = await allFiles(files)
    // a file that holds a credential never leaves the browser
    const safe = list.filter(([, t]) => redact(t) === t)
    const skipped = list.length - safe.length
    const have = new Set(safe.map(([p]) => p))
    for (const old of (await sh('git ls-files')).out.split('\n').filter((p) => p && !have.has(p)))
      await link.call('fs_delete', { path: `${DIR}/${old}` })
    for (const [path, text] of safe)
      await link.call('fs_write', { path: `${DIR}/${path}`, content: text, createDirs: true })
    const stamp = new Date().toISOString()
    await sh('git add -A')
    if (!(await sh('git diff --cached --quiet')).ok) await sh(`git commit -q -m ${quote(`Zod backup ${stamp}`)}`)
    const r = await sh('git push -u origin HEAD')
    state.lastError = r.ok ? '' : r.out.slice(0, 300)
    if (!r.ok) return { ok: false, error: state.lastError }
    state.lastBackupAt = stamp
    return { ok: true, files: safe.length, skipped }
  }

  async function pull() {
    if (!ready()) return { ok: false, error: NEEDS_DAEMON }
    const r = await sh('git pull --ff-only')
    if (!r.ok) return { ok: false, error: r.out.slice(0, 300) }
    const tree = await sh('git ls-files')
    let n = 0
    for (const path of tree.out.split('\n').filter(Boolean)) {
      const f = await link.call('fs_read', { path: `${DIR}/${path}` })
      if (!f.ok) continue
      let text = f.text
      try {
        const j = JSON.parse(f.text)
        if (typeof j.content === 'string') text = j.content
      } catch {}
      await files.write(path, text)
      n++
    }
    return { ok: true, files: n }
  }

  async function unlink() {
    if (!ready()) return { ok: false, error: NEEDS_DAEMON }
    const r = await sh('git remote remove origin')
    return r.ok ? { ok: true } : { ok: false, error: r.out.slice(0, 300) }
  }

  /** The hub's answer to /api/backup/git[/link|push|pull|unlink], or null for another path. */
  async function route(path, body) {
    const op = path.replace(/^\/api\/backup\/git\/?/, '')
    if (op === '') return status()
    if (op === 'link') return linkRepo(body)
    if (op === 'push') return push()
    if (op === 'pull') return pull()
    if (op === 'unlink') return unlink()
    return null
  }
  return { route, status, push, pull }
}
