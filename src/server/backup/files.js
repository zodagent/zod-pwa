// Attachment and checkpoint bytes in a backup. Paths from the file are data, never trusted filesystem destinations.
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { dataFolder } from '../core/data-root.js'
import { testPath } from '../core/test-guard.js'
import { assertNoCredentials, holdsCredential, withoutSecrets } from './state.js'

const MAX_FILE = 50 * 1024 * 1024
const MAX_CHECKPOINT_FILES = 300
const MAX_CHECKPOINT_BYTES = 20 * 1024 * 1024
// The two folders a backup takes whole: what a person reads (workspace) and what the app keeps for itself (state). the private config folder (keys, tokens,
// approvals) is never read here.
const TREES = {
  workspace: { files: 5000, bytes: 50 * 1024 * 1024 },
  state: { files: 20000, bytes: 100 * 1024 * 1024 },
}
const filesRoot = () => testPath('ZOD_FILES_DIR', process.env.ZOD_FILES_DIR, join(dataFolder(), 'files'))
const dataRoot = dataFolder

const safeName = (name) =>
  typeof name === 'string' &&
  name.length > 0 &&
  name.length <= 120 &&
  name !== '.' &&
  name !== '..' &&
  name !== 'meta.json' &&
  !/[\\/\u0000]/.test(name)
const safeRelative = (path) => {
  if (typeof path !== 'string' || !path || path.includes('\\') || path.includes('\u0000') || isAbsolute(path))
    return false
  const parts = path.split('/')
  return parts.every((part) => part && part !== '.' && part !== '..')
}
const inside = (root, path) => {
  const rel = relative(root, path)
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel))
}
const pathExists = (path) => {
  try {
    lstatSync(path)
    return true
  } catch (error) {
    if (error?.code === 'ENOENT') return false
    throw error
  }
}
const assertRegular = (path, label) => {
  const stat = lstatSync(path)
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`${label} is not a regular file`)
  if (stat.size > MAX_FILE) throw new Error(`${label} is too large to back up`)
  return stat
}
const assertDirectory = (path, label) => {
  const stat = lstatSync(path)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`${label} is not a regular directory`)
  return stat
}
const encode = (bytes, label) => {
  assertNoCredentials(bytes.toString('utf8'), label)
  return bytes.toString('base64')
}
const decode = (value, label, max = MAX_FILE) => {
  if (typeof value !== 'string' || value.length > Math.ceil(max / 3) * 4 + 4)
    throw new Error(`${label} has invalid bytes`)
  const bytes = Buffer.from(value, 'base64')
  if (bytes.toString('base64') !== value) throw new Error(`${label} has invalid base64`)
  if (bytes.length > max) throw new Error(`${label} is too large`)
  assertNoCredentials(bytes.toString('utf8'), label)
  return bytes
}

function snapshotAttachments(root) {
  if (!pathExists(root)) return []
  assertDirectory(root, 'the attachment root')
  const out = []
  for (const id of readdirSync(root).sort()) {
    if (!/^[a-f0-9]{16}$/.test(id)) throw new Error(`the attachment folder "${id}" is invalid`)
    const dir = join(root, id)
    assertDirectory(dir, `attachment folder "${id}"`)
    const metaPath = join(dir, 'meta.json')
    const metaStat = assertRegular(metaPath, `attachment metadata "${id}"`)
    if (metaStat.size > 1024 * 1024) throw new Error(`the attachment "${id}" has oversized metadata`)
    const meta = JSON.parse(readFileSync(metaPath, 'utf8'))
    if (meta.id !== id || !safeName(meta.name) || !Number.isSafeInteger(meta.size) || meta.size < 0)
      throw new Error(`the attachment "${id}" has invalid metadata`)
    const path = join(dir, meta.name)
    const fileStat = assertRegular(path, `attachment "${id}"`)
    const bytes = readFileSync(path)
    if (fileStat.size !== meta.size) throw new Error(`the attachment "${id}" has the wrong size`)
    const { path: _machinePath, ...safeMeta } = meta
    out.push({ id, name: meta.name, meta: safeMeta, data: encode(bytes, `attachment "${id}"`) })
  }
  return out
}

function snapshotCheckpointFiles(dir) {
  const files = []
  let bytes = 0
  const root = join(dir, 'files')
  if (!pathExists(root)) return files
  assertDirectory(root, 'the checkpoint file root')
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(current, entry.name)
      if (entry.isSymbolicLink()) throw new Error('a checkpoint contains a symbolic link')
      if (entry.isDirectory()) {
        walk(path)
        continue
      }
      if (!entry.isFile()) throw new Error('a checkpoint contains a special file')
      const rel = relative(root, path).split(sep).join('/')
      if (!safeRelative(rel)) throw new Error('a checkpoint has an unsafe path')
      const size = assertRegular(path, `checkpoint file "${rel}"`).size
      bytes += size
      if (files.length >= MAX_CHECKPOINT_FILES || bytes > MAX_CHECKPOINT_BYTES)
        throw new Error('a checkpoint exceeds the backup limits')
      files.push({ path: rel, data: encode(readFileSync(path), `checkpoint file "${rel}"`) })
    }
  }
  walk(root)
  return files
}

function readCheckpointManifest(id, dir) {
  const manifestPath = join(dir, 'manifest.json')
  const manifestStat = assertRegular(manifestPath, `checkpoint manifest "${id}"`)
  if (manifestStat.size > 4 * 1024 * 1024) throw new Error(`the checkpoint "${id}" has oversized metadata`)
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  if (manifest.id !== id || typeof manifest.folder !== 'string' || !Array.isArray(manifest.entries))
    throw new Error(`the checkpoint "${id}" has an invalid manifest`)
  assertNoCredentials(manifest, `the checkpoint "${id}"`)
  for (const entry of manifest.entries)
    if (!entry || typeof entry !== 'object' || !safeRelative(entry.rel) || typeof entry.existed !== 'boolean')
      throw new Error(`the checkpoint "${id}" has an unsafe entry`)
  return manifest
}

function snapshotCheckpoints(dataDir) {
  const root = join(dataDir, 'checkpoints')
  if (!pathExists(root)) return []
  assertDirectory(root, 'the checkpoint root')
  const out = []
  for (const hash of readdirSync(root).sort()) {
    if (!/^[a-f0-9]{12}$/.test(hash)) throw new Error('a checkpoint folder hash is invalid')
    const folder = join(root, hash)
    assertDirectory(folder, 'a checkpoint folder')
    for (const id of readdirSync(folder).sort()) {
      if (!/^[a-z0-9]{1,40}$/.test(id)) throw new Error('a checkpoint id is invalid')
      const dir = join(folder, id)
      assertDirectory(dir, 'a checkpoint folder')
      const manifest = readCheckpointManifest(id, dir)
      const files = snapshotCheckpointFiles(dir)
      if (files.length > MAX_CHECKPOINT_FILES) throw new Error('a checkpoint exceeds the backup limits')
      out.push({ hash, id, manifest, files })
    }
  }
  return out
}

// A state file may carry JSON a tool or a model produced: its credential-named fields are dropped and credential-shaped words redacted (the
// same scrub the backup always applied to its records). Everything else must already be clean (assertNoCredentials in encode).
function scrubbed(rel, bytes) {
  try {
    if (rel.endsWith('.json')) return Buffer.from(JSON.stringify(withoutSecrets(JSON.parse(bytes.toString('utf8')))))
    if (rel.endsWith('.jsonl'))
      return Buffer.from(
        `${bytes
          .toString('utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => JSON.stringify(withoutSecrets(JSON.parse(l))))
          .join('\n')}\n`,
      )
  } catch {
    /* not JSON after all: it is scanned as text */
  }
  return bytes
}

// The files the last snapshot left out because a credential is in them (the caller turns them into warnings).
let leftOut = []
export const takeLeftOut = () => {
  const out = leftOut
  leftOut = []
  return out
}

// One folder of the data folder, every file in it by relative path: no symbolic links, no special files, bounded.
function snapshotTree(dataDir, name) {
  const root = join(dataDir, name)
  const cap = TREES[name]
  const files = []
  let bytes = 0
  if (!pathExists(root)) return files
  assertDirectory(root, `the ${name} folder`)
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(current, entry.name)
      if (entry.name.endsWith('.tmp')) continue
      if (entry.isSymbolicLink()) throw new Error(`the ${name} folder contains a symbolic link`)
      if (entry.isDirectory()) {
        walk(path)
        continue
      }
      if (!entry.isFile()) throw new Error(`the ${name} folder contains a special file`)
      const rel = relative(root, path).split(sep).join('/')
      if (!safeRelative(rel)) throw new Error(`the ${name} folder has an unsafe path`)
      bytes += assertRegular(path, `${name} file "${rel}"`).size
      if (files.length >= cap.files || bytes > cap.bytes)
        throw new Error(`the ${name} folder exceeds the backup limits`)
      const raw = readFileSync(path)
      const bytesOut = name === 'state' ? scrubbed(rel, raw) : raw
      if (holdsCredential(bytesOut.toString('utf8'))) {
        leftOut.push(`${name}/${rel}`) // one file with a key in it never stops the rest from being backed up
        continue
      }
      files.push({ path: rel, data: encode(bytesOut, `${name} file "${rel}"`) })
    }
  }
  walk(root)
  return files
}

export function snapshotFiles({ filesDir = filesRoot(), dataDir = dataRoot() } = {}) {
  leftOut = []
  return {
    attachments: snapshotAttachments(filesDir),
    checkpoints: snapshotCheckpoints(dataDir),
    workspace: snapshotTree(dataDir, 'workspace'),
    state: snapshotTree(dataDir, 'state'),
  }
}

function preflightAttachments(entries) {
  if (!Array.isArray(entries)) throw new Error('files.attachments is not a list')
  const ids = new Set()
  return entries.map((entry) => {
    if (!entry || typeof entry !== 'object' || !/^[a-f0-9]{16}$/.test(entry.id) || ids.has(entry.id))
      throw new Error('the backup has an invalid attachment id')
    ids.add(entry.id)
    if (
      !safeName(entry.name) ||
      !entry.meta ||
      typeof entry.meta !== 'object' ||
      Array.isArray(entry.meta) ||
      entry.name !== entry.meta.name ||
      entry.meta.id !== entry.id
    )
      throw new Error('the backup attachment metadata is invalid')
    const bytes = decode(entry.data, `attachment "${entry.id}"`)
    if (entry.meta.size !== bytes.length) throw new Error('the backup attachment size is invalid')
    const { path: _path, ...meta } = entry.meta
    assertNoCredentials(meta, `attachment "${entry.id}" metadata`)
    return { id: entry.id, name: entry.name, meta, bytes }
  })
}

function preflightCheckpointFiles(entry) {
  if (!Array.isArray(entry.files) || entry.files.length > MAX_CHECKPOINT_FILES)
    throw new Error('the backup checkpoint file list is invalid')
  const paths = new Set()
  let bytes = 0
  const files = entry.files.map((file) => {
    if (!file || !safeRelative(file.path) || paths.has(file.path))
      throw new Error('the backup checkpoint has an unsafe path')
    paths.add(file.path)
    const data = decode(file.data, `checkpoint file "${file.path}"`, MAX_CHECKPOINT_BYTES)
    bytes += data.length
    if (bytes > MAX_CHECKPOINT_BYTES) throw new Error('the backup checkpoint is too large')
    return { path: file.path, bytes: data }
  })
  for (const file of files) {
    const parts = file.path.split('/')
    for (let i = 1; i < parts.length; i++) {
      if (paths.has(parts.slice(0, i).join('/'))) throw new Error('the backup checkpoint has conflicting file paths')
    }
  }
  for (const item of entry.manifest.entries)
    if (
      item.existed &&
      item.saved !== false &&
      !files.some((file) => file.path === item.rel || file.path.startsWith(`${item.rel}/`))
    )
      throw new Error('the backup checkpoint is missing saved content')
  return files
}

function preflightCheckpoints(entries) {
  if (!Array.isArray(entries)) throw new Error('files.checkpoints is not a list')
  const ids = new Set()
  return entries.map((entry) => {
    if (!entry || typeof entry !== 'object' || !/^[a-f0-9]{12}$/.test(entry.hash) || !/^[a-z0-9]{1,40}$/.test(entry.id))
      throw new Error('the backup has an invalid checkpoint id')
    const key = `${entry.hash}/${entry.id}`
    if (ids.has(key)) throw new Error('the backup repeats a checkpoint')
    ids.add(key)
    const manifest = entry.manifest
    if (
      !manifest ||
      manifest.id !== entry.id ||
      typeof manifest.folder !== 'string' ||
      !Array.isArray(manifest.entries)
    )
      throw new Error('the backup checkpoint manifest is invalid')
    assertNoCredentials(manifest, 'the backup checkpoint')
    for (const item of manifest.entries)
      if (!item || typeof item !== 'object' || !safeRelative(item.rel) || typeof item.existed !== 'boolean')
        throw new Error('the backup checkpoint has an unsafe path')
    const files = preflightCheckpointFiles(entry)
    return { hash: entry.hash, id: entry.id, manifest, files }
  })
}

function preflightTree(name, entries) {
  const cap = TREES[name]
  if (!Array.isArray(entries) || entries.length > cap.files) throw new Error(`files.${name} is not a valid list`)
  const paths = new Set()
  let bytes = 0
  const files = entries.map((file) => {
    if (!file || !safeRelative(file.path) || paths.has(file.path))
      throw new Error(`the backup ${name} has an unsafe path`)
    paths.add(file.path)
    const data = decode(file.data, `${name} file "${file.path}"`, cap.bytes)
    bytes += data.length
    if (bytes > cap.bytes) throw new Error(`the backup ${name} is too large`)
    return { path: file.path, bytes: data }
  })
  for (const file of files) {
    const parts = file.path.split('/')
    for (let i = 1; i < parts.length; i++)
      if (paths.has(parts.slice(0, i).join('/'))) throw new Error(`the backup ${name} has conflicting file paths`)
  }
  return files
}

export function preflightFiles(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot))
    throw new Error('the files section is invalid')
  return {
    attachments: preflightAttachments(snapshot.attachments),
    checkpoints: preflightCheckpoints(snapshot.checkpoints),
    workspace: preflightTree('workspace', snapshot.workspace ?? []),
    state: preflightTree('state', snapshot.state ?? []),
  }
}

function stagedDir(target) {
  mkdirSync(dirname(target), { recursive: true })
  return mkdtempSync(join(dirname(target), `.restore-${randomUUID()}-`))
}
function writeTree(root, files) {
  mkdirSync(root, { recursive: true })
  for (const file of files) {
    const target = resolve(root, file.path)
    if (!inside(root, target)) throw new Error('unsafe checkpoint path')
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, file.bytes)
  }
}
function replaceDir(stage, target) {
  const old = `${target}.old-${randomUUID()}`
  const hadOld = existsSync(target)
  if (hadOld) renameSync(target, old)
  try {
    renameSync(stage, target)
  } catch (error) {
    if (hadOld) renameSync(old, target)
    throw error
  }
  if (hadOld) rmSync(old, { recursive: true, force: true })
}

export function restorePreflightedFiles(checked, { filesDir = filesRoot(), dataDir = dataRoot() } = {}) {
  const stages = []
  let attachments = 0
  let checkpoints = 0
  let workspace = 0
  let state = 0
  try {
    for (const entry of checked.attachments) {
      const target = join(filesDir, entry.id)
      const stage = stagedDir(target)
      stages.push(stage)
      writeFileSync(join(stage, entry.name), entry.bytes)
      writeFileSync(join(stage, 'meta.json'), JSON.stringify({ ...entry.meta, path: join(target, entry.name) }))
      replaceDir(stage, target)
      stages.splice(stages.indexOf(stage), 1)
      attachments++
    }
    for (const entry of checked.checkpoints) {
      const target = join(dataDir, 'checkpoints', entry.hash, entry.id)
      const stage = stagedDir(target)
      stages.push(stage)
      writeTree(join(stage, 'files'), entry.files)
      writeFileSync(join(stage, 'manifest.json'), JSON.stringify(entry.manifest))
      replaceDir(stage, target)
      stages.splice(stages.indexOf(stage), 1)
      checkpoints++
    }
    // the workspace and the state are replaced as a whole: what the backup holds is what the folders hold afterwards (private/ is not touched)
    for (const name of ['workspace', 'state']) {
      const target = join(dataDir, name)
      const stage = stagedDir(target)
      stages.push(stage)
      writeTree(stage, checked[name])
      replaceDir(stage, target)
      stages.splice(stages.indexOf(stage), 1)
    }
    workspace = checked.workspace.length
    state = checked.state.length
  } finally {
    for (const stage of stages) rmSync(stage, { recursive: true, force: true })
  }
  return { attachments, checkpoints, workspace, state }
}
