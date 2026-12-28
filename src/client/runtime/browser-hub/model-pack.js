// The blind controller's model pack in the browser: download it from its own repository (github.com/zodagent/zod-blind-controller), check it, keep it on this device and hand it to the
// shadow tap. The model is DATA (a shape and some weights), never code: it is bounded, validated against this app's own protocol, hashed and self-tested before it is kept, and it is
// only ever run in shadow (it proposes, nothing acts). Specification: MODEL_PACK.md in the model repository. Off unless the person switches it on; nothing here runs in the background
// otherwise. Never throws: every failure is a plain answer that says which step failed, and what was installed before is left alone.
import { MAX_PACK_BYTES, selfTest, sha256Hex, validatePack } from '../micro/blind/pack.js'

export const MODEL_BASE = 'https://raw.githubusercontent.com/zodagent/zod-blind-controller/main/model/'
const FILE = 'cache/models/blind-controller.pack.json'
const MAX_MANIFEST_BYTES = 100_000
const TIMEOUT_MS = 15_000
const RETRY_MS = 30 * 60 * 1000 // after a failed download, no new attempt for half an hour (GitHub is not to be hammered)

class Step extends Error {
  constructor(step, message) {
    super(message)
    this.step = step
  }
}

const summary = (p) => ({
  name: p.name,
  version: p.version,
  mode: p.status.mode,
  trainable: p.network.trainable,
  gates: p.status.gates ?? {},
  weightsSha256: p.integrity.sha256,
})

export function createModelPacks({ files, fetchImpl, base = MODEL_BASE, now = Date.now }) {
  let loaded = null // the pack that passed every check, in memory
  let problem = '' // why what is stored (or the last download) was refused
  let flight = null // a download in progress
  let nextTry = 0

  async function getText(url, max) {
    let r
    try {
      r = await fetchImpl(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
      })
    } catch (e) {
      throw new Step('download', `could not reach ${new URL(url).host}: ${e?.message ?? e}`)
    }
    if (!r.ok)
      throw new Step(
        'download',
        `${new URL(url).host} answered ${r.status} for ${url.split('/').slice(-2).join('/')}${r.status === 404 ? ' (the repository may not be public yet)' : ''}`,
      )
    const text = await r.text()
    if (text.length > max) throw new Step('download', `${url.split('/').pop()} is larger than ${max} bytes`)
    return text
  }

  /** Every check a runtime owes a pack, in order. Throws a Step; returns the parsed pack. */
  async function check(text, expectSha = null) {
    if (expectSha && (await sha256Hex(text)) !== expectSha)
      throw new Step('verify', 'the downloaded file is not the one the manifest lists (its SHA-256 differs)')
    let pack
    try {
      pack = JSON.parse(text)
    } catch {
      throw new Step('validate', 'the file is not JSON')
    }
    const problems = await validatePack(pack)
    if (problems.length) throw new Step('validate', problems.join('; '))
    const wrong = selfTest(pack)
    if (wrong.length) throw new Step('self-test', `this app's forward pass disagrees with the pack: ${wrong[0]}`)
    return pack
  }

  /** What is stored, if it still passes every check (a stored file can be damaged or edited). */
  async function load() {
    if (loaded) return loaded
    let text = ''
    try {
      text = (await files.read(FILE)) || ''
    } catch {}
    if (!text) return null
    try {
      loaded = await check(text)
      problem = ''
    } catch (e) {
      problem = `the installed model is not usable and was ignored: ${e.message}`
    }
    return loaded
  }

  async function download() {
    const manifestText = await getText(`${base}manifest.json`, MAX_MANIFEST_BYTES)
    let entry
    try {
      const m = JSON.parse(manifestText)
      entry = m?.format === 'zod-model-manifest/1' && m.name === 'blind-controller' ? m.packs?.[m.latest] : null
    } catch {}
    if (
      !entry ||
      typeof entry.file !== 'string' ||
      !/^packs\/[a-z0-9.-]+\.pack\.json$/.test(entry.file) ||
      !/^[0-9a-f]{64}$/.test(entry.sha256 ?? '')
    )
      throw new Step('manifest', 'the manifest does not list a usable model')
    const text = await getText(`${base}${entry.file}`, MAX_PACK_BYTES)
    const pack = await check(text, entry.sha256)
    const same = loaded?.integrity?.sha256 === pack.integrity.sha256 && loaded?.version === pack.version
    if (!same) await files.write(FILE, text)
    loaded = pack
    problem = ''
    return { ok: true, changed: !same, installed: summary(pack) }
  }

  /** Download, check and install the latest pack. One at a time; a failure leaves what is installed as it was. */
  function install() {
    flight ||= download()
      .catch((e) => {
        nextTry = now() + RETRY_MS
        problem = e instanceof Step ? `${e.step}: ${e.message}` : `unexpected: ${e?.message ?? e}`
        return {
          ok: false,
          step: e?.step ?? 'unexpected',
          problem: e?.message ?? String(e),
          installed: loaded ? summary(loaded) : null,
        }
      })
      .finally(() => {
        flight = null
      })
    return flight
  }

  return {
    /** The pack in memory, or null: for code that cannot wait (the shadow tap, at every cycle). */
    cached: () => loaded,
    /** Look at what is stored; when there is nothing and the person has asked for the model, fetch it (not more often than every half hour). Resolves to the pack or null. */
    async ensure() {
      const have = await load()
      if (have || flight || now() < nextTry) return have
      void install()
      return null
    },
    load,
    install,
    async remove() {
      loaded = null
      problem = ''
      try {
        await files.remove(FILE)
      } catch {}
      return { ok: true }
    },
    async status() {
      const p = await load()
      return { installed: p ? summary(p) : null, problem, source: base, working: Boolean(flight) }
    },
    /** The hub's answer to /api/blind-model[/install]. */
    async route(method, sub) {
      if (method === 'POST' && sub === '/install') return { ...(await install()), ...(await this.status()) }
      if (method === 'DELETE' && sub === '') return this.remove()
      if (method === 'GET' && sub === '') return this.status()
      return null
    },
  }
}
