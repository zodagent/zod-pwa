// ── Backup to the person's own Git repository (GitHub or any other Git host) ─────────────────────────────────────────────────────────────
// One private repository, "zod-backup-repo", holds one file: zod-backup.json (the whole backup, one file). Zod never stores a
// password or a token: Git signs in the way it already does on this computer (the GitHub CLI `gh`, an SSH key or the credential helper).
// The local clone and the link live in the private config folder, so a restore never replaces the link and a backup never carries it.
//   status()  what is linked, whether the repository has a backup, and whether it is newer than this computer's last one
//   link()    link a repository by address, or create the private zod-backup-repo with `gh`
//   push()    make a backup and push it          pull()  restore from what the repository holds          unlink()  forget the link
import { execFile } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { configFolder } from '../core/data-root.js'
import { readJson, writeJson } from '../core/files.js'
import { buildBackup, restoreBackup } from './backup.js'

const REPO_NAME = 'zod-backup-repo'
const FILE = 'zod-backup.json'
const MAX_BYTES = 90 * 1024 * 1024 // GitHub refuses a file over 100 MB

const root = () => join(configFolder(), 'git-backup')
const repoDir = () => join(root(), 'repo')
const linkFile = () => join(root(), 'link.json')
const readLink = () => readJson(linkFile(), null)
/** Whether a repository is linked (cheap: no Git call). */
export const isLinked = () => !!readLink()

const ENV = {
  ...process.env,
  GIT_TERMINAL_PROMPT: '0', // never wait for a password in a window nobody sees
  GIT_ASKPASS: '',
  GCM_INTERACTIVE: 'never',
  GIT_SSH_COMMAND: process.env.GIT_SSH_COMMAND || 'ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new',
}

function run(cmd, args, { cwd, timeout = 120_000 } = {}) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, env: ENV, timeout, maxBuffer: 64 * 1024 * 1024 }, (error, stdout, stderr) =>
      resolve({ ok: !error, out: String(stdout || '').trim(), err: String(stderr || error?.message || '').trim() }),
    )
  })
}
const git = (args, cwd = repoDir(), timeout) => run('git', args, { cwd, timeout })

// The sentence a person can act on, from Git's own message.
function plainError(text) {
  const t = String(text || '')
  if (/could not read Username|Authentication failed|Permission denied|403|401|terminal prompts disabled/i.test(t))
    return 'Git could not sign in. Sign in once with the GitHub CLI (gh auth login) or add an SSH key, then try again.'
  if (/not found|does not exist|Repository not found|404/i.test(t))
    return 'That repository was not found, or this computer has no access to it.'
  if (/Could not resolve host|unable to access|Connection|timed out/i.test(t))
    return 'Could not reach the Git host. Check the connection.'
  if (/file exceeds|large files|100 MB/i.test(t)) return 'The backup is too large for this Git host (100 MB per file).'
  return t.split('\n').find(Boolean) || 'Git failed'
}
const fail = (text) => {
  throw new Error(plainError(text))
}

// A web address with a token in it is refused: the address is stored, and nothing in the config folder may hold a credential.
function checkAddress(url) {
  const u = String(url || '').trim()
  if (!u) throw new Error('Paste the address of a repository, for example https://github.com/you/zod-backup-repo')
  if (/^[a-z]+:\/\/[^/@\s]+:[^/@\s]+@/i.test(u) || /^https?:\/\/[^/@\s]+@/i.test(u))
    throw new Error('Do not put a password or a token in the address; Git signs in on its own (gh auth login).')
  if (!/^(https?:\/\/|ssh:\/\/|git@|file:\/\/)/i.test(u) && !u.startsWith('/'))
    throw new Error('That does not look like a Git address (https://…, git@…)')
  return u
}

async function ghState() {
  const v = await run('gh', ['--version'], { timeout: 8000 })
  if (!v.ok) return { gh: false, ghUser: '' }
  const who = await run('gh', ['api', 'user', '-q', '.login'], { timeout: 15_000 })
  return { gh: true, ghUser: who.ok ? who.out : '' }
}

async function prepareClone(url) {
  mkdirSync(root(), { recursive: true })
  const dir = repoDir()
  if (!existsSync(join(dir, '.git'))) {
    mkdirSync(dir, { recursive: true })
    const i = await git(['init', '-q'], dir)
    if (!i.ok) fail(i.err)
  }
  await git(['config', 'user.name', 'Zod'])
  await git(['config', 'user.email', 'zod@localhost'])
  await git(['config', 'commit.gpgsign', 'false'])
  const has = await git(['remote', 'get-url', 'origin'])
  const r = has.ok ? await git(['remote', 'set-url', 'origin', url]) : await git(['remote', 'add', 'origin', url])
  if (!r.ok) fail(r.err)
}

// Fetch and read what the repository holds: { has, at, sha, branch }. has=false means an empty repository or no backup file in it yet.
async function remoteInfo(link) {
  const f = await git(['fetch', '-q', 'origin'], undefined, 60_000)
  if (!f.ok) {
    if (/couldn't find remote ref|no refs|empty/i.test(f.err)) return { has: false }
    return { error: plainError(f.err) }
  }
  const heads = await git(['for-each-ref', '--format=%(refname:short)', 'refs/remotes/origin'])
  const names = heads.out.split('\n').filter((n) => n && !n.endsWith('/HEAD'))
  const branch = names.includes(`origin/${link.branch}`) ? link.branch : names[0]?.replace(/^origin\//, '')
  if (!branch) return { has: false }
  const log = await git(['log', '-1', '--format=%H%n%cI', `origin/${branch}`, '--', FILE])
  const [sha, at] = log.out.split('\n')
  if (!sha) return { has: false, branch }
  return { has: true, sha, at, branch }
}

export async function status({ check = true } = {}) {
  const link = readLink()
  const base = await ghState()
  if (!link) return { linked: false, ...base, repoName: REPO_NAME }
  const out = {
    linked: true,
    ...base,
    repoName: REPO_NAME,
    remote: link.remote,
    branch: link.branch,
    lastBackupAt: link.lastBackupAt || '',
  }
  if (!check) return out
  const info = await remoteInfo(link)
  if (info.error) return { ...out, error: info.error }
  out.remoteHasBackup = info.has
  out.remoteAt = info.at || ''
  out.remoteNewer = !!(
    info.has &&
    info.sha !== link.lastSha &&
    Date.parse(info.at) > Date.parse(link.lastBackupAt || 0) + 1000
  )
  return out
}

export async function link({ url, create = false, private: priv = true } = {}) {
  let remote = ''
  if (create) {
    const g = await ghState()
    if (!g.gh)
      throw new Error('The GitHub CLI (gh) is not installed. Paste the address of a private repository instead.')
    if (!g.ghUser) throw new Error('Sign in to GitHub once with: gh auth login')
    const slug = `${g.ghUser}/${REPO_NAME}`
    const exists = await run('gh', ['repo', 'view', slug, '--json', 'isPrivate,url'], { timeout: 30_000 })
    if (exists.ok) {
      let info = {}
      try {
        info = JSON.parse(exists.out)
      } catch {
        /* use the slug */
      }
      if (info.isPrivate === false)
        throw new Error(`${slug} exists and is public. Make it private on GitHub first; Zod keeps private data in it.`)
      remote = info.url ? `${info.url}.git` : `https://github.com/${slug}.git`
    } else {
      const made = await run(
        'gh',
        ['repo', 'create', slug, priv ? '--private' : '--public', '--description', 'Zod backup (private)'],
        { timeout: 60_000 },
      )
      if (!made.ok) fail(made.err)
      remote = `https://github.com/${slug}.git`
    }
    await run('gh', ['auth', 'setup-git'], { timeout: 15_000 }) // let plain git use gh's sign-in for this host
  } else remote = checkAddress(url)

  await prepareClone(remote)
  const probe = await git(['ls-remote', '--heads', 'origin'], undefined, 45_000)
  if (!probe.ok) fail(probe.err)
  const heads = probe.out.split('\n').filter(Boolean)
  const branch = /refs\/heads\/main$/m.test(probe.out) ? 'main' : heads[0]?.split('refs/heads/')[1] || 'main'
  const prev = readLink() || {}
  writeJson(
    linkFile(),
    {
      remote,
      branch,
      linkedAt: new Date().toISOString(),
      lastBackupAt: prev.remote === remote ? prev.lastBackupAt || '' : '',
      lastSha: prev.remote === remote ? prev.lastSha || '' : '',
    },
    0o600,
  )
  return status()
}

export async function unlink() {
  rmSync(root(), { recursive: true, force: true })
  return { linked: false }
}

export async function push() {
  const l = readLink()
  if (!l) throw new Error('No repository is linked yet')
  await prepareClone(l.remote)
  const info = await remoteInfo(l)
  if (info.error) throw new Error(info.error)
  if (info.has) {
    // continue from what the repository holds, so the history stays one line and nothing is overwritten
    const c = await git(['checkout', '-q', '-B', info.branch, `origin/${info.branch}`])
    if (!c.ok) fail(c.err)
  } else {
    const c = await git(['checkout', '-q', '-B', l.branch || 'main'])
    if (!c.ok) fail(c.err)
  }
  const made = await buildBackup()
  const text = `${JSON.stringify(made.backup)}\n`
  if (Buffer.byteLength(text) > MAX_BYTES)
    throw new Error('The backup is larger than a Git host allows (about 90 MB). Download it as a file instead.')
  writeFileSync(join(repoDir(), FILE), text)
  writeFileSync(
    join(repoDir(), 'README.md'),
    `# Zod backup\n\nA private backup made by Zod Agent. \`${FILE}\` holds your chats, routines, agents and settings. It holds no passwords or keys.\nKeep this repository **private**. To get it back: open Zod, Settings, Backup, Restore from Git.\n`,
  )
  const add = await git(['add', '-A'])
  if (!add.ok) fail(add.err)
  const when = new Date().toISOString()
  const staged = await git(['diff', '--cached', '--quiet'])
  let sha
  if (staged.ok) {
    sha = (await git(['rev-parse', 'HEAD'])).out // nothing changed since the last backup
  } else {
    const cm = await git(['commit', '-q', '-m', `Zod backup ${when}`])
    if (!cm.ok) fail(cm.err)
    sha = (await git(['rev-parse', 'HEAD'])).out
  }
  const branch = (await git(['rev-parse', '--abbrev-ref', 'HEAD'])).out || 'main'
  const pushed = await git(['push', '-q', '-u', 'origin', `HEAD:refs/heads/${branch}`], undefined, 300_000)
  if (!pushed.ok) fail(pushed.err)
  writeJson(linkFile(), { ...l, branch, lastBackupAt: when, lastSha: sha }, 0o600)
  return { ok: true, at: when, unchanged: staged.ok, bytes: Buffer.byteLength(text), warnings: made.warnings || [] }
}

export async function pull() {
  const l = readLink()
  if (!l) throw new Error('No repository is linked yet')
  await prepareClone(l.remote)
  const info = await remoteInfo(l)
  if (info.error) throw new Error(info.error)
  if (!info.has) throw new Error('The repository has no Zod backup yet')
  const shown = await git(['show', `origin/${info.branch}:${FILE}`])
  if (!shown.ok) fail(shown.err)
  let data
  try {
    data = JSON.parse(shown.out)
  } catch {
    throw new Error('The backup in the repository is not readable')
  }
  const r = await restoreBackup(data)
  writeJson(linkFile(), { ...l, branch: info.branch, lastBackupAt: info.at, lastSha: info.sha }, 0o600)
  return { ok: true, at: info.at, ...r }
}
