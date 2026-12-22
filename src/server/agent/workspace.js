// ── The working folder: the agent codes in a folder the person chose, like a terminal coding agent ────────────────────────────────────
// Settings > workFolder is the one folder the agent may read, search, change and run commands in. Every path is relative to it and cannot
// leave it. Reading and searching never ask; writing, editing and running a command do, unless Auto is on (the same gate as everything else).

import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { appSettings } from '../core/settings.js'
import { runCommand } from './process-task.js'

const SKIP = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-desktop',
  'build',
  '.next',
  '.cache',
  '__pycache__',
  '.venv',
  'target',
])

export const expand = (p) => {
  const s = String(p || '').trim()
  return s === '~' ? homedir() : s.startsWith('~/') ? join(homedir(), s.slice(2)) : s
}
export const folderOf = () => {
  const f = expand(appSettings().workFolder)
  return f && existsSync(f) && statSync(f).isDirectory() ? resolve(f) : ''
}

// a path inside the folder, or an error: nothing resolves outside it (.. and links included)
function inside(rel, { mustExist = true } = {}) {
  const root = folderOf()
  if (!root)
    throw new Error(
      'no working folder is chosen: ask the person to pick one (the Environment card, or the + menu in the message box)',
    )
  const full = resolve(root, String(rel || '.'))
  const real = existsSync(full)
    ? realpathSync(full)
    : resolve(realpathSync(dirname(full) && existsSync(dirname(full)) ? dirname(full) : root), basename(full))
  const base = realpathSync(root)
  if (real !== base && !real.startsWith(base + sep)) throw new Error(`"${rel}" is outside the working folder`)
  if (mustExist && !existsSync(full)) throw new Error(`no such path: ${rel}`)
  return { root, full }
}
const relOf = (root, full) => relative(root, full) || '.'

function walk(dir, root, out, { depth = 4, limit = 400 } = {}) {
  if (out.length >= limit || depth < 0) return
  let names = []
  try {
    names = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of names.sort((a, b) => b.isDirectory() - a.isDirectory() || a.name.localeCompare(b.name))) {
    if (out.length >= limit) return
    if (e.name.startsWith('.') && e.name !== '.env.example' && e.name !== '.gitignore') continue
    if (SKIP.has(e.name)) continue
    const p = join(dir, e.name)
    out.push(relOf(root, p) + (e.isDirectory() ? '/' : ''))
    if (e.isDirectory()) walk(p, root, out, { depth: depth - 1, limit })
  }
}

const git = (api, args, cwd, context, timeoutSec = 8) =>
  runCommand(api, 'git', args, {
    cwd,
    timeoutSec,
    context,
    options: {
      abandonOnRestart: true,
      ownership: api.taskId
        ? { kind: 'task', taskId: api.taskId }
        : { kind: 'conversation', conversationId: api.conversationId },
    },
  })

// what the panel shows: the folder, its git branch and how much changed (read-only git, short, and kept for a few seconds)
let gitSeen = { root: '', at: 0, value: null }
function gitFacts(root) {
  if (gitSeen.root === root && Date.now() - gitSeen.at < 4000) return gitSeen.value
  let value = { branch: '', added: 0, removed: 0, files: 0 }
  const run = (args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', timeout: 2500 })
    return r.status === 0 ? String(r.stdout).trim() : null
  }
  const branch = run(['rev-parse', '--abbrev-ref', 'HEAD'])
  if (branch !== null) {
    const m = /(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/.exec(
      run(['diff', '--shortstat', 'HEAD']) || '',
    )
    value = { branch, files: Number(m?.[1] || 0), added: Number(m?.[2] || 0), removed: Number(m?.[3] || 0) }
  }
  gitSeen = { root, at: Date.now(), value }
  return value
}

export function workspaceInfo() {
  const root = folderOf()
  return { folder: root || '', name: root ? basename(root) : '', ...(root ? gitFacts(root) : {}) }
}

// the folder browser the panel uses to pick one (directories only; the person's own computer)
export function browse(path) {
  const p = resolve(expand(path) || homedir())
  if (!existsSync(p) || !statSync(p).isDirectory()) throw new Error(`not a folder: ${path}`)
  let dirs = []
  try {
    dirs = readdirSync(p, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b))
  } catch {
    /* unreadable */
  }
  return { path: p, parent: dirname(p) !== p ? dirname(p) : '', home: homedir(), dirs }
}

// one command in the working folder, shaped for a model: no colour codes, the end of a long output kept, how long it took
const MAX_OPEN = 2 * 1024 * 1024
export function treeOf(path) {
  const { root, full } = inside(path)
  if (!statSync(full).isDirectory()) throw new Error('not a folder')
  const out = []
  for (const e of readdirSync(full, { withFileTypes: true })) {
    if (e.name === '.git' || e.name === 'node_modules') {
      out.push({ name: e.name, path: relOf(root, join(full, e.name)), dir: e.isDirectory(), muted: true })
      continue
    }
    out.push({ name: e.name, path: relOf(root, join(full, e.name)), dir: e.isDirectory() })
  }
  return out.sort((a, b) => b.dir - a.dir || a.name.localeCompare(b.name))
}
export function readFileIn(path) {
  const { full } = inside(path),
    st = statSync(full)
  if (st.isDirectory()) throw new Error('that is a folder')
  if (st.size > MAX_OPEN) throw new Error(`too large to open here (${Math.round(st.size / 1024)} KB)`)
  const raw = readFileSync(full)
  if (raw.includes(0)) throw new Error('a binary file: it cannot be edited as text')
  return { path, content: raw.toString('utf8'), size: st.size }
}
const RAW_TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
}
/** A file's bytes with its type, for the panel's preview of pictures and documents. Inside the folder, at most 25 MB. */
export function rawFile(path) {
  const { full } = inside(path),
    st = statSync(full)
  if (!st.isFile()) throw new Error('that is a folder')
  if (st.size > 25 * 1024 * 1024) throw new Error(`too large to preview (${Math.round(st.size / 1048576)} MB)`)
  const ext = full.split('.').pop().toLowerCase()
  return { bytes: readFileSync(full), type: RAW_TYPES[ext] || 'application/octet-stream' }
}
/** Files in the work folder whose path has every word of the query in it (case does not matter): for the panel's search box. */
export function findFiles(query, limit = 60) {
  const words = String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
  if (!words.length) return []
  const root = folderOf()
  if (!root) throw new Error('no working folder is chosen')
  const out = []
  walk(root, root, out, { depth: 8, limit: 6000 })
  return out.filter((p) => !p.endsWith('/') && words.every((w) => p.toLowerCase().includes(w))).slice(0, limit)
}
export const gitIn = (args) => {
  const root = folderOf()
  return root ? git(args, root) : ''
}
