import { afterAll, beforeAll, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { confine, filesRoute, MAX_FILE_BYTES } from '../../../src/server/hub/files-api.js'

let base
let outside
beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'zod-files-'))
  outside = mkdtempSync(join(tmpdir(), 'zod-outside-'))
  for (const d of ['workspace/chats', 'state/tools', 'private', 'locks']) mkdirSync(join(base, d), { recursive: true })
  writeFileSync(join(base, 'private/key.txt'), 'secret')
  writeFileSync(join(base, 'state/tools/policy.json'), '{}')
  writeFileSync(join(outside, 'loot.txt'), 'loot')
})
afterAll(() => {
  rmSync(base, { recursive: true, force: true })
  rmSync(outside, { recursive: true, force: true })
})

const call = (method, rel, body, opts = {}) =>
  filesRoute(new Request(`http://local.test/api/files/${rel}`, { method, body }), rel, { base, ...opts })

test('a file is written whole, read back, listed and deleted', async () => {
  const put = await call('PUT', 'workspace/chats/a.md', '# Hello\n')
  expect(put.status).toBe(200)
  expect(await put.json()).toMatchObject({ ok: true, path: 'workspace/chats/a.md', size: 8 })
  const got = await call('GET', 'workspace/chats/a.md')
  expect(got.status).toBe(200)
  expect(got.headers.get('content-type')).toContain('text/markdown')
  expect(await got.text()).toBe('# Hello\n')
  const list = await (await call('GET', 'workspace/chats/')).json()
  expect(list.entries).toEqual([expect.objectContaining({ name: 'a.md', dir: false, size: 8 })])
  expect((await call('DELETE', 'workspace/chats/a.md')).status).toBe(200)
  expect((await call('GET', 'workspace/chats/a.md')).status).toBe(404)
})

test('a listing is sorted, hides half-written files and says a missing folder is empty', async () => {
  for (const n of ['b.md', 'a.md']) await call('PUT', `workspace/list/${n}`, 'x')
  writeFileSync(join(base, 'workspace/list/c.md.123.tmp'), 'half')
  mkdirSync(join(base, 'workspace/list/sub'))
  const l = await (await call('GET', 'workspace/list/')).json()
  expect(l.entries.map((e) => e.name)).toEqual(['a.md', 'b.md', 'sub'])
  expect(l.entries.find((e) => e.name === 'sub').dir).toBe(true)
  expect(await (await call('GET', 'workspace/nothing-here/')).json()).toEqual({
    ok: true,
    path: 'workspace/nothing-here',
    entries: [],
  })
})

test('a write is atomic: the old text or the new text, no temporary file left, a failed write changes nothing', async () => {
  await call('PUT', 'workspace/x/note.md', 'old')
  await Promise.all(
    Array.from({ length: 20 }, (_, i) => call('PUT', 'workspace/x/note.md', `version ${i}`.padEnd(50_000, '.'))),
  )
  const text = readFileSync(join(base, 'workspace/x/note.md'), 'utf8')
  expect(text).toMatch(/^version \d+\.+$/)
  expect(text.length).toBe(50_000)
  expect(readdirSync(join(base, 'workspace/x'))).toEqual(['note.md'])
  // a folder where the file should go: refused, and the folder is untouched
  mkdirSync(join(base, 'workspace/x/dir'))
  expect((await call('PUT', 'workspace/x/dir', 'nope')).status).toBe(400)
  expect(existsSync(join(base, 'workspace/x/dir'))).toBe(true)
})

test('a path cannot climb out: dots, absolute paths, backslashes, drive letters, links', async () => {
  for (const bad of [
    'workspace/../private/key.txt',
    'workspace/chats/../../private/key.txt',
    '../outside.txt',
    '/etc/passwd',
    'workspace/..\\private\\key.txt',
    'workspace/C:/x',
    'workspace/./a.md',
    'workspace/a\0.md',
  ]) {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const r = await call(method, bad, method === 'PUT' ? 'x' : undefined)
      expect([400, 403]).toContain(r.status)
    }
  }
  expect(readFileSync(join(base, 'private/key.txt'), 'utf8')).toBe('secret')
  symlinkSync(outside, join(base, 'workspace/escape'))
  for (const method of ['GET', 'PUT', 'DELETE']) {
    const r = await call(method, 'workspace/escape/loot.txt', method === 'PUT' ? 'x' : undefined)
    expect(r.status).toBe(403)
  }
  expect(readFileSync(join(outside, 'loot.txt'), 'utf8')).toBe('loot')
})

test('private/ and locks/ are never reached, and state/ can be read but not changed', async () => {
  for (const rel of ['private/key.txt', 'private/', 'locks/x', 'Private/key.txt', 'workspace2/a', 'elsewhere/a']) {
    for (const method of ['GET', 'PUT', 'DELETE']) {
      expect((await call(method, rel, method === 'PUT' ? 'x' : undefined)).status).toBe(403)
    }
  }
  expect(await (await call('GET', 'state/tools/policy.json')).text()).toBe('{}')
  expect((await call('PUT', 'state/tools/policy.json', '{"all":"allow"}')).status).toBe(403)
  expect((await call('DELETE', 'state/tools/policy.json')).status).toBe(403)
  expect(readFileSync(join(base, 'state/tools/policy.json'), 'utf8')).toBe('{}')
  // the top folders themselves cannot be written over or deleted
  expect((await call('PUT', 'workspace', 'x')).status).toBe(400)
  expect((await call('DELETE', 'workspace')).status).toBe(400)
  expect(() => confine('', base)).toThrow()
})

test('a caller that is not at this computer gets nothing, and big bodies are refused', async () => {
  for (const method of ['GET', 'PUT', 'DELETE'])
    expect((await call(method, 'workspace/a.md', 'x', { remote: true })).status).toBe(403)
  const big = new Uint8Array(MAX_FILE_BYTES + 1)
  expect((await call('PUT', 'workspace/big.bin', big)).status).toBe(413)
  expect(existsSync(join(base, 'workspace/big.bin'))).toBe(false)
  expect((await call('POST', 'workspace/a.md', 'x')).status).toBe(405)
})

test('on a fresh data folder nothing exists yet: a listing is empty and a first write creates the folders', async () => {
  const fresh = mkdtempSync(join(tmpdir(), 'zod-fresh-'))
  try {
    expect(await (await call('GET', 'workspace/notifications/', undefined, { base: fresh })).json()).toMatchObject({
      ok: true,
      entries: [],
    })
    expect((await call('GET', 'workspace/settings.json', undefined, { base: fresh })).status).toBe(404)
    expect((await call('PUT', 'workspace/notifications/n.md', 'x', { base: fresh })).status).toBe(200)
    expect(readFileSync(join(fresh, 'workspace/notifications/n.md'), 'utf8')).toBe('x')
  } finally {
    rmSync(fresh, { recursive: true, force: true })
  }
})
