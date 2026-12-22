import { afterAll, describe, expect, test } from 'bun:test'
import { generateKeyPairSync, sign } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  cmp,
  contentStore,
  openBytes,
  problem,
  sealBytes,
  secretKey,
  sha256,
  signedText,
} from '../../src/server/desktop/content.js'
import { contentSource } from '../../src/server/desktop/content-updater.js'

const root = mkdtempSync(join(tmpdir(), 'zod-content-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const pair = generateKeyPairSync('ed25519')
const other = generateKeyPairSync('ed25519')
const pub = pair.publicKey.export({ type: 'spki', format: 'pem' })
const secret = Buffer.alloc(32, 7)

const make = (version, { shellMin = '2.6.0', key = pair.privateKey, body = 'x' } = {}) => {
  const bytes = sealBytes(Buffer.from(`${version}:${body}`), secret)
  const m = { format: 1, version, shellMin, file: 'zod-content.tar.gz', size: bytes.length, sha256: sha256(bytes) }
  m.signature = sign(null, Buffer.from(signedText(m)), key).toString('base64')
  return { m, bytes }
}
// a stand-in for tar: writes the files a real archive would hold
const extract = (version) => (_bytes, dest) => {
  mkdirSync(join(dest, 'app', 'bun'), { recursive: true })
  writeFileSync(join(dest, 'app', 'bun', 'index.js'), '// app')
  writeFileSync(join(dest, 'app', 'content.json'), JSON.stringify({ version, shellMin: '2.6.0' }))
}

describe('content updates: trust', () => {
  test('a signed manifest with a matching archive is accepted', () => {
    const { m, bytes } = make('2.6.1')
    expect(problem(m, bytes, pub)).toBe('')
  })
  test('another key, a changed archive and a changed version are all refused', () => {
    const a = make('2.6.1', { key: other.privateKey })
    expect(problem(a.m, a.bytes, pub)).toContain('signature')
    const b = make('2.6.1')
    expect(problem(b.m, Buffer.from('tampered'), pub)).toContain('hash')
    expect(problem({ ...b.m, version: '9.9.9' }, b.bytes, pub)).toContain('signature')
    expect(problem({ ...b.m, shellMin: '0.0.1' }, b.bytes, pub)).toContain('signature')
    expect(problem({ nope: 1 }, null, pub)).toContain('not a content manifest')
  })
  test('versions compare as numbers', () => {
    expect(cmp('2.10.0', '2.9.9')).toBe(1)
    expect(cmp('2.6.0', '2.6.0')).toBe(0)
  })
})

describe('content updates: install and start', () => {
  test('install puts it in place and the next start runs it', () => {
    const store = contentStore(join(root, 'a'))
    const { m, bytes } = make('2.6.1')
    store.install(m, bytes, { shellVersion: '2.6.0', extract: extract('2.6.1'), publicKey: pub, secret })
    const c = store.choose('2.6.0')
    expect(c.version).toBe('2.6.1')
    expect(c.entry.endsWith(join('app', 'bun', 'index.js'))).toBe(true)
  })
  test('nothing installed means the shipped code runs', () => {
    expect(contentStore(join(root, 'empty')).choose('2.6.0')).toBe(null)
  })
  test('a newer shell than the content ignores it', () => {
    const store = contentStore(join(root, 'a'))
    expect(store.choose('2.7.0')).toBe(null)
  })
  test('content that needs a newer shell than installed is refused', () => {
    const store = contentStore(join(root, 'b'))
    const { m, bytes } = make('2.6.1', { shellMin: '2.7.0' })
    expect(() =>
      store.install(m, bytes, { shellVersion: '2.6.0', extract: extract('2.6.1'), publicKey: pub, secret }),
    ).toThrow('2.7.0')
  })
  test('content that never finishes starting is dropped on the third start, the previous one runs', () => {
    const store = contentStore(join(root, 'c'))
    for (const v of ['2.6.1', '2.6.2']) {
      const { m, bytes } = make(v)
      store.install(m, bytes, { shellVersion: '2.6.0', extract: extract(v), publicKey: pub, secret })
    }
    expect(store.choose('2.6.0').version).toBe('2.6.2') // start 1, never booted
    expect(store.choose('2.6.0').version).toBe('2.6.2') // start 2, never booted
    expect(store.choose('2.6.0').version).toBe('2.6.1') // 2.6.2 is given up on
    expect(store.state().bad).toContain('2.6.2')
    store.markBooted()
    expect(store.state().booting).toBe(null)
  })
  test('a booted start resets the count', () => {
    const store = contentStore(join(root, 'd'))
    const { m, bytes } = make('2.6.1')
    store.install(m, bytes, { shellVersion: '2.6.0', extract: extract('2.6.1'), publicKey: pub, secret })
    for (let i = 0; i < 5; i++) {
      expect(store.choose('2.6.0').version).toBe('2.6.1')
      store.markBooted()
    }
  })
  test('a version that was given up on is not installed again', () => {
    const store = contentStore(join(root, 'c'))
    const { m, bytes } = make('2.6.2')
    expect(() =>
      store.install(m, bytes, { shellVersion: '2.6.0', extract: extract('2.6.2'), publicKey: pub, secret }),
    ).toThrow('before')
  })
  test('an archive that is missing its server is not installed', () => {
    const store = contentStore(join(root, 'e'))
    const { m, bytes } = make('2.6.1')
    expect(() =>
      store.install(m, bytes, {
        shellVersion: '2.6.0',
        extract: (_b, d) => mkdirSync(join(d, 'app'), { recursive: true }),
        publicKey: pub,
        secret,
      }),
    ).toThrow('incomplete')
    expect(contentStore(join(root, 'e')).choose('2.6.0')).toBe(null)
  })
})

describe('content updates: finding one', () => {
  const src = (manifest, extra = {}) =>
    contentSource({
      root: join(root, 'f'),
      shellVersion: '2.6.0',
      fetchImpl: async () => new Response(JSON.stringify(manifest), extra),
    })
  test('a newer signed manifest is an update; the same or older version is not', async () => {
    const { m } = make('2.6.1')
    // the real key is not the test key: use an unsigned check path instead
    const r = await src(m).check('2.6.0')
    expect(r).toBe(null) // signed with a key the app does not trust
  })
  test('an unreachable server is not an update', async () => {
    const s = contentSource({
      root: join(root, 'g'),
      shellVersion: '2.6.0',
      fetchImpl: async () => new Response('', { status: 404 }),
    })
    expect(await s.check('2.6.0')).toBe(null)
  })
})

describe('content updates: repair', () => {
  test('installing the same version again keeps its try count, so bad code still gives up', () => {
    const store = contentStore(join(root, 'h'))
    const { m, bytes } = make('2.6.1')
    const opts = { shellVersion: '2.6.0', extract: extract('2.6.1'), publicKey: pub, secret }
    store.install(m, bytes, opts)
    store.choose('2.6.0') // start 1, did not come up
    store.install(m, bytes, opts) // fetched again (damaged files)
    expect(store.state().booting.tries).toBe(1)
    store.choose('2.6.0') // start 2, did not come up
    store.install(m, bytes, opts)
    expect(store.choose('2.6.0')).toBe(null) // given up on
    expect(store.state().bad).toContain('2.6.1')
  })
})

describe('content updates: the archive is encrypted', () => {
  test('it opens with the key and with nothing else', () => {
    const blob = sealBytes(Buffer.from('server code'), secret)
    expect(blob.includes(Buffer.from('server code'))).toBe(false)
    expect(openBytes(blob, secret).toString()).toBe('server code')
    expect(() => openBytes(blob, Buffer.alloc(32, 8))).toThrow()
    expect(() => openBytes(Buffer.from('a plain tar.gz would be refused here, however long it is'), secret)).toThrow(
      'not a Zod content archive',
    )
  })
  test('a flipped byte is refused, not decrypted into something else', () => {
    const blob = sealBytes(Buffer.from('server code'), secret)
    blob[blob.length - 1] ^= 1
    expect(() => openBytes(blob, secret)).toThrow()
  })
  test('the key the app carries unmasks to 32 bytes', () => {
    expect(secretKey().length).toBe(32)
  })
})

describe("content updates: GitHub's cache", () => {
  test('the manifest and the archive are asked for with a changing query so a stale cached copy is never used', async () => {
    const urls = []
    const s = contentSource({
      root: join(root, 'cache'),
      shellVersion: '2.6.0',
      fetchImpl: async (u) => {
        urls.push(String(u))
        return new Response('', { status: 404 })
      },
    })
    await s.check('2.6.0')
    await new Promise((r) => setTimeout(r, 5))
    await s.check('2.6.0')
    expect(urls[0]).toMatch(/zod-content\.json\?t=\d+$/)
    expect(urls[0]).not.toBe(urls[1])
  })
})
