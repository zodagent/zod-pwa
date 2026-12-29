import { describe, expect, test } from 'bun:test'
import { createDaemonBacked, shaOf } from '../../src/client/runtime/browser-hub/daemon-backed.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

/** The daemon's hub store (hubstore.go) as an object: the same routes, the same hashes. */
function fakeDaemon({ breakPut = () => false } = {}) {
  const files = new Map() // path -> { text, mtime }
  const secrets = new Map()
  const trash = []
  let clock = 1000
  const ok = (j = {}) => ({ status: 200, json: { ok: true, ...j } })
  const missing = { status: 404, json: { ok: false } }
  const routes = {
    index: async () =>
      ok({
        id: 'd1',
        rev: 1,
        files: await Promise.all(
          [...files].map(async ([p, v]) => ({
            path: p,
            size: v.text.length,
            mtime: v.mtime,
            sha: await shaOf(v.text),
          })),
        ),
      }),
    file: async (_m, url) => {
      const v = files.get(url.searchParams.get('path'))
      return v ? ok({ text: v.text, mtime: v.mtime, sha: await shaOf(v.text) }) : missing
    },
    put: async (_m, _u, body) => {
      if (breakPut(body.path)) return ok({ sha: 'wrong' })
      const old = files.get(body.path)
      if (body.keep && old && old.text !== body.text) trash.push({ path: body.path, text: old.text })
      files.set(body.path, { text: body.text, mtime: ++clock })
      return ok({ mtime: clock, sha: await shaOf(body.text) })
    },
    remove: async (_m, _u, body) => {
      const gone = [...files.keys()].filter((k) => k === body.path || k.startsWith(`${body.path}/`))
      for (const k of gone) files.delete(k)
      return ok({ removed: gone.length })
    },
    secrets: async () => ok({ names: [...secrets.keys()] }),
    secret: async (method, url, body) => {
      if (method === 'GET') {
        const name = url.searchParams.get('name')
        return secrets.has(name) ? ok({ value: secrets.get(name) }) : missing
      }
      if (body.value) secrets.set(body.name, body.value)
      else secrets.delete(body.name)
      return ok()
    },
  }
  return {
    files,
    secrets,
    trash,
    async handle(method, path, body) {
      const url = new URL(path, 'http://x')
      const route = routes[url.pathname.replace('/api/daemon/hub/', '')]
      return route ? route(method, url, body) : missing
    },
  }
}

async function browserWith(data, daemon, { initial = {}, paired = true } = {}) {
  const legacy = memoryAdapter()
  for (const [k, v] of Object.entries(data)) await legacy.put(k, v)
  const page = {} // what the page keeps of the secrets
  const events = []
  const backed = createDaemonBacked({
    legacy,
    initial,
    persistSecret: (k, v) => (page[k] = v),
    getApi: () => (paired && daemon ? (m, p, b) => daemon.handle(m, p, b) : null),
    emit: (e) => events.push(e),
  })
  await backed.start()
  return { backed, legacy, page, events, files: createFileStore(backed.adapter) }
}
const file = (text, mtime = 500) => ({ text, mtime })
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

describe('the browser empties itself into the daemon, checked, then follows it', () => {
  test('first meeting: every file goes up, each is checked by hash, then the browser keeps nothing', async () => {
    const daemon = fakeDaemon()
    const b = await browserWith(
      { 'chats/a.md': file('# a'), 'workspace/settings.json': file('{"x":1}'), 'cache/wall.json': file('[]') },
      daemon,
    )
    expect([...daemon.files.keys()].sort()).toEqual(['cache/wall.json', 'chats/a.md', 'workspace/settings.json'])
    expect(await b.legacy.keys()).toEqual([]) // the browser's own store is empty
    expect(await b.files.read('chats/a.md')).toBe('# a') // the hub still reads it, from the working copy
    expect(b.events.find((e) => e.kind === 'daemon_sync')).toMatchObject({ ok: true, uploaded: 3 })
    expect(b.backed.status()).toMatchObject({ migrated: true, online: true, pending: 0 })
  })

  test('a file that does not verify stops the move: nothing is deleted from the browser', async () => {
    const daemon = fakeDaemon({ breakPut: (p) => p === 'chats/bad.md' })
    const b = await browserWith({ 'chats/ok.md': file('ok'), 'chats/bad.md': file('bad') }, daemon)
    expect((await b.legacy.keys()).sort()).toEqual(['chats/bad.md', 'chats/ok.md'])
    expect(b.backed.status().migrated).toBe(false)
    expect(b.events.find((e) => e.kind === 'daemon_sync')).toMatchObject({ ok: false, failed: ['chats/bad.md'] })
    expect(await b.files.read('chats/bad.md')).toBe('bad')
  })

  test('the daemon already has other content: the newer one wins and the other is never lost', async () => {
    const daemon = fakeDaemon()
    daemon.files.set('chats/newerHere.md', file('old on daemon', 100))
    daemon.files.set('chats/newerThere.md', file('fresh on daemon', 9000))
    const b = await browserWith(
      { 'chats/newerHere.md': file('fresh here', 5000), 'chats/newerThere.md': file('stale here', 400) },
      daemon,
    )
    expect(daemon.files.get('chats/newerHere.md').text).toBe('fresh here')
    expect(daemon.trash).toEqual([{ path: 'chats/newerHere.md', text: 'old on daemon' }]) // the replaced one is kept
    expect(daemon.files.get('chats/newerThere.md').text).toBe('fresh on daemon')
    expect(daemon.files.get('imported/chats/newerThere.md.400').text).toBe('stale here') // this browser's older copy is kept beside it
    expect(await b.files.read('chats/newerThere.md')).toBe('fresh on daemon')
  })

  test('an empty daemon (it may answer files: null) is no obstacle to the move', async () => {
    const daemon = fakeDaemon()
    const handle = daemon.handle.bind(daemon)
    daemon.handle = async (m, p, body) => {
      const r = await handle(m, p, body)
      if (p.includes('/hub/index') && r.json.files.length === 0) r.json.files = null
      return r
    }
    const b = await browserWith({ 'chats/a.md': file('a') }, daemon)
    expect(daemon.files.get('chats/a.md').text).toBe('a')
    expect(await b.legacy.keys()).toEqual([])
  })

  test('a browser with nothing (or the next start) is filled from the daemon', async () => {
    const daemon = fakeDaemon()
    daemon.files.set('chats/x.md', file('from the daemon'))
    daemon.files.set('memory/m.md', file('m'))
    const b = await browserWith({}, daemon)
    expect((await b.files.list('chats')).map((e) => e.name)).toEqual(['x.md'])
    expect(await b.files.read('memory/m.md')).toBe('m')
    expect(await b.legacy.keys()).toEqual([])
  })

  test('writes and deletes go to the daemon; a deletion made elsewhere arrives', async () => {
    const daemon = fakeDaemon()
    daemon.files.set('chats/a.md', file('a'))
    const b = await browserWith({}, daemon)
    await b.files.write('chats/b.md', 'b')
    await b.files.remove('chats/a.md')
    await wait(450)
    expect(daemon.files.get('chats/b.md').text).toBe('b')
    expect(daemon.files.has('chats/a.md')).toBe(false)
    daemon.files.set('chats/c.md', file('c from another window', 9999))
    await b.backed.onEvent('store', { op: 'put', path: 'chats/c.md', sha: await shaOf('c from another window') })
    expect(await b.files.read('chats/c.md')).toBe('c from another window')
    daemon.files.delete('chats/b.md')
    await b.backed.onEvent('store', { op: 'del', path: 'chats/b.md' })
    expect(await b.files.read('chats/b.md')).toBeNull()
    await wait(350)
    expect(b.events.some((e) => e.kind === 'state_patch' && e.patch.files.includes('chats/c.md'))).toBe(true) // the open window is told
  })

  test('its own write coming back as an event is not read again', async () => {
    const daemon = fakeDaemon()
    const b = await browserWith({}, daemon)
    await b.files.write('chats/a.md', 'mine')
    await wait(450)
    let reads = 0
    const handle = daemon.handle.bind(daemon)
    daemon.handle = (m, p, body) => {
      if (p.includes('/hub/file')) reads++
      return handle(m, p, body)
    }
    await b.backed.onEvent('store', { op: 'put', path: 'chats/a.md', sha: await shaOf('mine') })
    expect(reads).toBe(0)
  })

  test('with no daemon yet nothing is lost: the browser keeps writing to its own store until the move', async () => {
    const b = await browserWith({ 'chats/a.md': file('a') }, null, { paired: false })
    await b.files.write('chats/new.md', 'written before pairing')
    expect((await b.legacy.keys()).sort()).toEqual(['chats/a.md', 'chats/new.md'])
    expect(b.backed.status().migrated).toBe(false)
  })

  test('a daemon without the store leaves the browser as it was', async () => {
    const old = { handle: async () => ({ status: 404, json: null }) }
    const b = await browserWith({ 'chats/a.md': file('a') }, old)
    expect(await b.legacy.keys()).toEqual(['chats/a.md'])
    expect(b.backed.status()).toMatchObject({ migrated: false, unsupported: true })
  })
})

describe('the model keys', () => {
  test('the key the browser held goes to the daemon, is checked, and leaves the browser', async () => {
    const daemon = fakeDaemon()
    const b = await browserWith({}, daemon, { initial: { llmApiKey: 'sk-abc', daemon: '{"port":8780,"token":"t"}' } })
    expect(daemon.secrets.get('llmApiKey')).toBe('sk-abc')
    expect(b.page.llmApiKey).toBe('') // cleared from the page's storage
    expect(b.backed.secrets.get('llmApiKey')).toBe('sk-abc') // the hub still reads it
    expect(b.page.daemon).toBeUndefined() // the pairing token is the page's to keep: it is never touched
  })

  test('a browser with no key gets it from the daemon', async () => {
    const daemon = fakeDaemon()
    daemon.secrets.set('decisionApiKey', 'dk-1')
    const b = await browserWith({}, daemon)
    expect(b.backed.secrets.get('decisionApiKey')).toBe('dk-1')
  })

  test('a key typed now goes to the daemon at once; if it cannot, the browser keeps it until it can', async () => {
    const daemon = fakeDaemon()
    const b = await browserWith({}, daemon)
    b.backed.secrets.set('llmApiKey', 'sk-new')
    await wait(30)
    expect(daemon.secrets.get('llmApiKey')).toBe('sk-new')
    expect(b.page.llmApiKey).toBe('')
    b.backed.secrets.set('llmApiKey', '')
    await wait(30)
    expect(daemon.secrets.has('llmApiKey')).toBe(false)

    const offline = await browserWith({}, null, { paired: false })
    offline.backed.secrets.set('llmApiKey', 'sk-offline')
    await wait(30)
    expect(offline.page.llmApiKey).toBe('sk-offline')
  })
})
