// A durable key/value store in a folder, for the zod object's `store` (a program's saved state). The one place in Zod
// where keys come from outside, so a key is turned into a path with care: `a:b` is the file a/b.json (or b.txt when the text is not JSON),
// and any character that is not a letter, digit, . _ - is written as ~XX, so a key can never climb out of the folder.
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { writeAtomic } from '../server/core/files.js'

const part = (p) =>
  p === '' || p === '.' || p === '..'
    ? p.replace(/\./g, '~2e') || '~00'
    : p.replace(/[^A-Za-z0-9._-]/g, (c) => `~${c.charCodeAt(0).toString(16).padStart(2, '0')}`)

const slurp = (path) => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

/** @param {string} dir */
export function fileStore(dir) {
  const base = (key) => {
    const parts = String(key).split(':').map(part)
    return join(dir, ...parts.slice(0, -1), parts.at(-1))
  }
  return {
    get: (k) => slurp(`${base(k)}.json`) ?? slurp(`${base(k)}.txt`) ?? undefined,
    set(k, v) {
      const text = v == null ? '' : String(v)
      let ext = '.txt'
      try {
        JSON.parse(text)
        ext = '.json'
      } catch {
        /* text */
      }
      writeAtomic(base(k) + ext, text)
      rmSync(base(k) + (ext === '.json' ? '.txt' : '.json'), { force: true })
    },
    close: () => {},
  }
}
