// The model pack in the browser: download from the model repository, check, install, and run in shadow. What must hold: nothing is downloaded or run unless the person switched it on,
// every damaged or foreign pack is refused and leaves what was installed alone, the hub never throws, the model only watches (the harness decides exactly what it did before),
// and the notes it writes are numbers.
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { createModelPacks, MODEL_BASE } from '../../src/client/runtime/browser-hub/model-pack.js'
import { createPolicyHost } from '../../src/client/runtime/browser-hub/policy-host.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createTraces } from '../../src/client/runtime/browser-hub/traces.js'

const PACK = readFileSync(new URL('../fixtures/blind-controller-1.0.0.pack.json', import.meta.url), 'utf8')
const sha = async (t) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('')
const manifestOf = async (text = PACK) =>
  JSON.stringify({
    format: 'zod-model-manifest/1',
    name: 'blind-controller',
    latest: '1.0.0',
    packs: { '1.0.0': { file: 'packs/blind-controller-1.0.0.pack.json', sha256: await sha(text) } },
  })

/** A stand-in for the network: the repository's two files, or whatever the test serves instead. It counts every call. */
function repo(over = {}) {
  const calls = []
  const fetchImpl = async (url) => {
    calls.push(url)
    const files = {
      [`${MODEL_BASE}manifest.json`]: over.manifest,
      [`${MODEL_BASE}packs/blind-controller-1.0.0.pack.json`]: over.pack,
    }
    if (over.down) throw new Error('offline')
    const body = files[url]
    return body === undefined ? new Response('not found', { status: 404 }) : new Response(body)
  }
  return { fetchImpl, calls }
}
const hub = async (over = {}) => {
  const net = repo({ manifest: await manifestOf(), pack: PACK, ...over })
  const files = createFileStore(memoryAdapter())
  return { ...net, files, models: createModelPacks({ files, fetchImpl: net.fetchImpl }) }
}

describe('install', () => {
  test('downloads, checks, keeps and reports the model; installing again changes nothing', async () => {
    const h = await hub()
    const r = await h.models.install()
    expect(r.ok).toBe(true)
    expect(r.changed).toBe(true)
    expect(r.installed).toMatchObject({
      name: 'blind-controller',
      version: '1.0.0',
      mode: 'shadow-only',
      trainable: 931,
    })
    expect(r.installed.gates.G6).toBe('fail')
    expect(await h.files.read('cache/models/blind-controller.pack.json')).toBe(PACK)
    expect((await h.models.install()).changed).toBe(false)
    expect((await h.models.status()).installed.version).toBe('1.0.0')
  })

  test('a fresh start finds the stored model and checks it again', async () => {
    const h = await hub()
    await h.models.install()
    const again = createModelPacks({
      files: h.files,
      fetchImpl: async () => Promise.reject(new Error('no network needed')),
    })
    expect(again.cached()).toBeNull() // nothing is loaded until it is asked for
    expect((await again.status()).installed.version).toBe('1.0.0')
    expect(again.cached()).not.toBeNull()
  })

  test('the file is not the one the manifest lists: refused, nothing kept', async () => {
    const h = await hub({ pack: PACK.replace('"version": "1.0.0"', '"version": "1.0.1"') })
    const r = await h.models.install()
    expect(r).toMatchObject({ ok: false, step: 'verify' })
    expect(await h.files.read('cache/models/blind-controller.pack.json')).toBeFalsy()
  })

  test('a pack with altered weights, even with a manifest that vouches for it, is refused', async () => {
    const bad = PACK.replace(/("weights": \[)([-0-9.]+)/, (_m, a, n) => `${a}${Number(n) + 0.5}`)
    expect(bad).not.toBe(PACK)
    const h = await hub({ pack: bad, manifest: await manifestOf(bad) })
    const r = await h.models.install()
    expect(r).toMatchObject({ ok: false, step: 'validate' })
    expect(r.problem).toMatch(/hash/)
  })

  test('a pack that would make the forward pass disagree is refused by the self-test', async () => {
    const pack = JSON.parse(PACK)
    pack.conformance[3].logits[0] += 0.01
    const bad = JSON.stringify(pack)
    const h = await hub({ pack: bad, manifest: await manifestOf(bad) })
    expect(await h.models.install()).toMatchObject({ ok: false, step: 'self-test' })
  })

  test('another protocol is refused', async () => {
    const pack = JSON.parse(PACK)
    pack.protocol.hash = 'f'.repeat(64)
    const bad = JSON.stringify(pack)
    const h = await hub({ pack: bad, manifest: await manifestOf(bad) })
    const r = await h.models.install()
    expect(r.step).toBe('validate')
    expect(r.problem).toMatch(/protocol/)
  })

  test('an update that fails leaves the installed model as it was', async () => {
    const h = await hub()
    await h.models.install()
    const worse = createModelPacks({
      files: h.files,
      fetchImpl: repo({ manifest: await manifestOf('x'), pack: 'x' }).fetchImpl,
    })
    const r = await worse.install()
    expect(r.ok).toBe(false)
    expect(r.installed?.version ?? (await worse.status()).installed.version).toBe('1.0.0')
    expect(await h.files.read('cache/models/blind-controller.pack.json')).toBe(PACK)
  })

  test('offline, not found (a private repository), a bad manifest, a manifest naming another path, too large: each says what happened and none throws', async () => {
    expect((await (await hub({ down: true })).models.install()).step).toBe('download')
    const missing = await (await hub({ manifest: undefined })).models.install()
    expect(missing.step).toBe('download')
    expect(missing.problem).toMatch(/404/)
    expect((await (await hub({ manifest: '{not json' })).models.install()).step).toBe('manifest')
    const m = JSON.parse(await manifestOf())
    m.packs['1.0.0'].file = '../../evil.json'
    expect((await (await hub({ manifest: JSON.stringify(m) })).models.install()).step).toBe('manifest')
    const huge = await hub({ pack: 'x'.repeat(2_000_001), manifest: await manifestOf('x'.repeat(2_000_001)) })
    expect((await huge.models.install()).step).toBe('download')
  })

  test('a stored file that was damaged is ignored, and says so', async () => {
    const h = await hub()
    await h.models.install()
    await h.files.write('cache/models/blind-controller.pack.json', PACK.replace('"weights": [', '"weights": [9, '))
    const fresh = createModelPacks({ files: h.files, fetchImpl: h.fetchImpl })
    expect((await fresh.status()).installed).toBeNull()
    expect((await fresh.status()).problem).toMatch(/not usable/)
  })

  test('remove deletes it', async () => {
    const h = await hub()
    await h.models.install()
    await h.models.remove()
    expect((await h.models.status()).installed).toBeNull()
    expect(await h.files.read('cache/models/blind-controller.pack.json')).toBeFalsy()
  })

  test('the hub routes answer, and an unknown one is left alone', async () => {
    const h = await hub()
    expect((await h.models.route('GET', '')).installed).toBeNull()
    expect((await h.models.route('POST', '/install')).installed.version).toBe('1.0.0')
    expect(await h.models.route('PATCH', '/x')).toBeNull()
    expect((await h.models.route('DELETE', '')).ok).toBe(true)
  })
})

const fakeRun = () => ({
  history: [{ gist: 'zod_status {} -> ok: x' }],
  before: 0,
  last: { ok: true, text: 'x', outside: false },
  objective: 'do the thing',
  mode: 'ask first',
  recalled: false,
  depth: 0,
  decider: {},
  tools: [{}],
  st: {
    times: [
      { kind: 'decision', ms: 400 },
      { kind: 'model', ms: 900 },
    ],
  },
  budget: { limits: { seconds: 300, calls: 80, steps: 40 } },
})

describe('in the harness', () => {
  const host = async (settings, over = {}) => {
    const h = await hub(over)
    const traces = createTraces({ files: h.files, getSettings: () => settings })
    return { ...h, traces, policy: createPolicyHost({ traces, getSettings: () => settings, blind: h.models }) }
  }
  const d = { op: 'call', name: 'zod_status', args: null }

  test('off (the default): nothing is downloaded, nothing is recorded', async () => {
    const h = await host({})
    h.policy.cycle(fakeRun(), 0, true, { ...d }, () => {})
    expect(h.calls).toEqual([])
    expect((await h.traces.rows('blind')).length).toBe(0)
  })

  test('on with the model installed: one numbers-only record per cycle, and the harness decides what it always did', async () => {
    const on = await host({ blindShadow: true })
    const off = await host({})
    await on.models.install()
    const a = on.policy.cycle(fakeRun(), 0, true, { ...d }, () => {})
    const b = off.policy.cycle(fakeRun(), 0, true, { ...d }, () => {})
    expect(a).toEqual(b)
    const rows = await on.traces.rows('blind')
    expect(rows.length).toBe(1)
    expect(Object.values(rows[0]).filter((v) => typeof v !== 'number' && typeof v !== 'string').length).toBe(0)
    expect(rows[0]).toMatchObject({ k: 'blind', v: 1 })
    expect(rows[0].pOp).toBeGreaterThanOrEqual(0)
    expect(rows[0].missing).toBeGreaterThan(0) // the real harness cannot give most of the inputs, and the record says so
    expect((await on.traces.rows('cycle')).length).toBe(1) // the harness's own note is still written
  })

  test('on but not installed: it fetches once (not at every cycle), the cycle is not observed, nothing throws', async () => {
    const h = await host({ blindShadow: true })
    for (let i = 0; i < 5; i++) expect(() => h.policy.cycle(fakeRun(), i, i === 0, { ...d }, () => {})).not.toThrow()
    await h.models.status()
    await new Promise((r) => setTimeout(r, 20))
    expect(h.calls.length).toBe(2) // the manifest and the pack, once
    h.policy.cycle(fakeRun(), 9, false, { ...d }, () => {})
    expect((await h.traces.rows('blind')).length).toBe(1) // observed as soon as it was installed
  })

  test('on but the repository cannot be reached: no throw, no record, and no new attempt for half an hour', async () => {
    let t = 1_000_000
    const net = repo({ down: true })
    const files = createFileStore(memoryAdapter())
    const models = createModelPacks({ files, fetchImpl: net.fetchImpl, now: () => t })
    const traces = createTraces({ files, getSettings: () => ({ blindShadow: true }) })
    const policy = createPolicyHost({ traces, getSettings: () => ({ blindShadow: true }), blind: models })
    for (let i = 0; i < 4; i++) policy.cycle(fakeRun(), i, i === 0, { ...d }, () => {})
    await new Promise((r) => setTimeout(r, 20))
    expect(net.calls.length).toBe(1)
    expect((await traces.rows('blind')).length).toBe(0)
    t += 31 * 60 * 1000
    policy.cycle(fakeRun(), 5, false, { ...d }, () => {})
    await new Promise((r) => setTimeout(r, 20))
    expect(net.calls.length).toBe(2)
  })

  test('removed while on: it stops recording', async () => {
    const h = await host({ blindShadow: true })
    await h.models.install()
    h.policy.cycle(fakeRun(), 0, true, { ...d }, () => {})
    await h.models.remove()
    h.policy.cycle(fakeRun(), 1, false, { ...d }, () => {})
    expect((await h.traces.rows('blind')).length).toBe(1)
  })

  test('the setting is guarded: the agent has to ask the person before it can switch the download on', async () => {
    const { SETTING_KEYS } = await import('../../src/shared/settings-keys.js')
    expect(SETTING_KEYS.blindShadow).toMatchObject({ def: false, type: 'bool', guard: true })
  })
})
