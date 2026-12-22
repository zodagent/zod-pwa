// ── Files in the chat: what the person attaches, and what the agent makes for them to download ─────────────────────────
// Every file lives in ~/.zodagent/files/<id>/<name> (ZOD_FILES_DIR in tests), with a small meta.json. The window uploads with
// POST /api/attachments (the raw bytes, the name in x-file-name) and gets { id, name, size, type, url }; GET /api/attachments/<id> serves it
// (?download=1 as an attachment). The agent reads an attachment with file_read and makes a file with file_write, which answers with
// the link to download it.

import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { dataFolder } from '../core/data-root.js'
import { testPath } from '../core/test-guard.js'

const filesDir = () => testPath('ZOD_FILES_DIR', process.env.ZOD_FILES_DIR, join(dataFolder(), 'files'))
const MAX = 50 * 1024 * 1024
const TEXT_EXT = new Set([
  '.txt',
  '.md',
  '.markdown',
  '.csv',
  '.tsv',
  '.json',
  '.jsonl',
  '.xml',
  '.html',
  '.htm',
  '.css',
  '.js',
  '.mjs',
  '.ts',
  '.jsx',
  '.tsx',
  '.py',
  '.rb',
  '.go',
  '.rs',
  '.java',
  '.c',
  '.h',
  '.cpp',
  '.cs',
  '.php',
  '.sh',
  '.sql',
  '.yaml',
  '.yml',
  '.toml',
  '.ini',
  '.log',
  '.env',
  '.svg',
  '.ics',
  '.vcf',
])
const TYPES = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.html': 'text/html',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.xml': 'application/xml',
  '.zip': 'application/zip',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm',
  '.mp4': 'video/mp4',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}

const safeName = (n) =>
  basename(String(n || 'file'))
    .replace(/[^\w.\- ()]+/g, '_')
    .replace(/^\.+/, '')
    .slice(0, 120) || 'file'
const typeOf = (name, given = '') =>
  given && given !== 'application/octet-stream'
    ? given
    : TYPES[extname(name).toLowerCase()] ||
      (TEXT_EXT.has(extname(name).toLowerCase()) ? 'text/plain' : 'application/octet-stream')
const isText = (name, type = '') =>
  /^text\/|json|xml|javascript|csv|yaml|svg/.test(type) || TEXT_EXT.has(extname(name).toLowerCase())
const human = (n) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`

const view = (meta) => ({
  ...meta,
  sizeText: human(meta.size),
  url: `/api/attachments/${meta.id}`,
  download: `/api/attachments/${meta.id}?download=1`,
})

export function saveFile(name, bytes, { type = '', by = 'person' } = {}) {
  const buf = Buffer.isBuffer(bytes)
    ? bytes
    : typeof bytes === 'string'
      ? Buffer.from(bytes, 'utf8')
      : Buffer.from(bytes)
  if (buf.length > MAX) throw new Error('that file is larger than 50 MB')
  const id = randomUUID().replace(/-/g, '').slice(0, 16)
  const nm = safeName(name)
  const dir = join(filesDir(), id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, nm), buf)
  const meta = { id, name: nm, type: typeOf(nm, type), size: buf.length, by, at: Date.now(), path: join(dir, nm) }
  writeFileSync(join(dir, 'meta.json'), JSON.stringify(meta))
  return view(meta)
}

export function getFile(ref) {
  const r = String(ref || '').trim()
  if (/^[a-f0-9]{16}$/.test(r) && existsSync(join(filesDir(), r, 'meta.json')))
    return view(JSON.parse(readFileSync(join(filesDir(), r, 'meta.json'), 'utf8')))
  // by name: the newest file of that name
  const all = listFiles().filter((f) => f.name.toLowerCase() === r.toLowerCase())
  return all[0] || null
}

export function listFiles(limit = 200) {
  const d = filesDir()
  if (!existsSync(d)) return []
  const out = []
  for (const id of readdirSync(d)) {
    try {
      out.push(view(JSON.parse(readFileSync(join(d, id, 'meta.json'), 'utf8'))))
    } catch {
      /* not a file folder */
    }
  }
  return out.sort((a, b) => b.at - a.at).slice(0, limit)
}

// the text of a file, a slice at a time
export function readText(f, { start = 0, maxChars = 20000 } = {}) {
  if (!isText(f.name, f.type)) return null
  const t = readFileSync(f.path, 'utf8')
  const from = Math.max(0, Number(start) || 0)
  const cap = Math.max(500, Math.min(80000, Number(maxChars) || 20000))
  return {
    text: t.slice(from, from + cap),
    length: t.length,
    ...(from + cap < t.length ? { more: `call again with start=${from + cap}` } : {}),
  }
}

export const fileBytes = (f) => readFileSync(f.path)
export const fileExists = (f) => !!f && existsSync(f.path) && statSync(f.path).isFile()
