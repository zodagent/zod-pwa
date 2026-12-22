// ── Content updates: the app's code without a new installer ───────────────────────────────────────────────────────────────────
// The native shell (launcher, window, Bun, Chromium) is built once per system and changes rarely. Everything people see and use (the server
// code, the UI, the wallpapers) is the same on every system, so it is built once, on the release machine, as one signed archive
// ("content") that every installed app downloads and runs in place of the code it shipped with:
//
//   <data>/content/versions/<version>/app/bun/index.js            the server (needs the shell's modules: see build-content.mjs)
//                                         app/views/mainview/    the UI
//   <data>/content/state.json   { current, previous, bad: [], booting: { version, at, tries } }
//
// Safety, in the order a bad update could hurt:
//   1. an archive is installed only if its SHA-256 and its Ed25519 signature (the release machine's private key, the public half is in
//      content-key.js) match: a stolen GitHub token cannot push code to every user;
//   2. content that asks for a newer shell than the installed one is not run (the person gets the full update instead);
//   3. content that does not finish starting twice in a row is marked bad and the previous (or the shipped) code runs again.
import { createCipheriv, createDecipheriv, createHash, createPublicKey, randomBytes, verify } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { CONTENT_PUBLIC_KEY, CONTENT_SEAL } from './content-key.js'

export const cmp = (a, b) => {
  const pa = String(a || '0')
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
  const pb = String(b || '0')
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++)
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0) ? 1 : -1
  return 0
}

// ── The archive is encrypted (AES-256-GCM): the releases repo is public, and what is in it must not be readable code ─────────────────
const MAGIC = Buffer.from('ZODC1')
/** The archive key: stored masked in content-key.js, unmasked here. */
export function secretKey(publicKey = CONTENT_PUBLIC_KEY, seal = CONTENT_SEAL) {
  const mask = createHash('sha256').update(publicKey).digest()
  return Buffer.from(Buffer.from(seal, 'hex').map((b, i) => b ^ mask[i]))
}
export function sealBytes(plain, key) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([c.update(plain), c.final()])
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body])
}
export function openBytes(blob, key) {
  if (blob.length < 33 || !blob.subarray(0, 5).equals(MAGIC)) throw new Error('not a Zod content archive')
  const d = createDecipheriv('aes-256-gcm', key, blob.subarray(5, 17))
  d.setAuthTag(blob.subarray(17, 33))
  return Buffer.concat([d.update(blob.subarray(33)), d.final()])
}

/** What the release machine signs: the version, the oldest shell it runs on, and the archive's hash. */
export const signedText = (m) => `zod-content/1\n${m.version}\n${m.shellMin}\n${m.sha256}`
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** Is this manifest signed by the release key, and does the archive match it? Returns '' when fine, else why not. */
export function problem(manifest, bytes, publicKey = CONTENT_PUBLIC_KEY) {
  if (manifest?.format !== 1 || !/^\d+\.\d+\.\d+$/.test(String(manifest.version))) return 'not a content manifest'
  if (!/^\d+\.\d+\.\d+$/.test(String(manifest.shellMin))) return 'not a content manifest'
  if (!/^[0-9a-f]{64}$/.test(String(manifest.sha256))) return 'not a content manifest'
  try {
    const key = createPublicKey(publicKey)
    if (!verify(null, Buffer.from(signedText(manifest)), key, Buffer.from(String(manifest.signature), 'base64')))
      return 'the signature does not match'
  } catch {
    return 'the signature could not be checked'
  }
  if (bytes && sha256(bytes) !== manifest.sha256) return 'the download does not match its hash'
  return ''
}

const read = (p, fallback) => {
  try {
    return JSON.parse(readFileSync(p, 'utf8'))
  } catch {
    return fallback
  }
}

export function contentStore(root) {
  const stateFile = join(root, 'state.json')
  const dirOf = (v) => join(root, 'versions', v)
  const state = () => ({ current: null, previous: null, bad: [], booting: null, ...read(stateFile, {}) })
  const save = (s) => {
    mkdirSync(root, { recursive: true })
    const tmp = `${stateFile}.tmp`
    writeFileSync(tmp, JSON.stringify(s))
    renameSync(tmp, stateFile)
  }
  const usable = (v, shellVersion) => {
    const meta = read(join(dirOf(v), 'app', 'content.json'), null)
    return (
      !!meta &&
      cmp(meta.version, shellVersion) > 0 &&
      cmp(shellVersion, meta.shellMin) >= 0 &&
      existsSync(join(dirOf(v), 'app', 'bun', 'index.js'))
    )
  }

  return {
    state,
    dirOf,
    /**
     * Which content to run at this start: `{ version, dir, entry }`, or null to run the code the app shipped with.
     * Notes the start as "booting"; markBooted() (called once the app is up) clears it.
     */
    choose(shellVersion) {
      const s = state()
      let want = s.current
      if (want && s.booting?.version === want && s.booting.tries >= 2) {
        // it did not come up the last two times: do not run it a third time
        s.bad = [...new Set([...s.bad, want])]
        s.current = s.previous && !s.bad.includes(s.previous) ? s.previous : null
        s.previous = null
        s.booting = null
        save(s)
        want = s.current
      }
      if (want && !usable(want, shellVersion)) want = null // gone, damaged, or the shell is newer than it now
      if (!want) {
        if (s.current !== null || s.booting) save({ ...s, current: want, booting: null })
        return null
      }
      const tries = s.booting?.version === want ? s.booting.tries + 1 : 1
      save({ ...s, booting: { version: want, at: Date.now(), tries } })
      return {
        version: want,
        dir: join(dirOf(want), 'app'),
        entry: join(dirOf(want), 'app', 'bun', 'index.js'),
      }
    },
    markBooted() {
      const s = state()
      if (s.booting) save({ ...s, booting: null })
    },
    /** Put a verified archive in place (extract, check, rename) and make it the version the next start runs. */
    install(manifest, bytes, { shellVersion, extract, publicKey, secret = secretKey() }) {
      const why = problem(manifest, bytes, publicKey)
      if (why) throw new Error(`update rejected: ${why}`)
      if (cmp(shellVersion, manifest.shellMin) < 0)
        throw new Error(`this update needs Zod ${manifest.shellMin} or newer installed`)
      const s = state()
      if (s.bad.includes(manifest.version)) throw new Error('that update did not start on this computer before')
      unpack(dirOf(manifest.version), manifest, openBytes(bytes, secret), extract)
      save({
        ...s,
        previous: s.current && s.current !== manifest.version ? s.current : s.previous,
        current: manifest.version,
        booting: s.booting?.version === manifest.version ? s.booting : null,
      })
      // keep this one and the one before it; older ones are no longer a way back
      prune(join(root, 'versions'), new Set([manifest.version, s.current, s.previous].filter(Boolean)))
    },
  }
}

// extract beside the final folder, check what came out, then rename: a half-unpacked update can never be the one that runs
function unpack(dest, manifest, bytes, extract) {
  const tmp = `${dest}.tmp`
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(tmp, { recursive: true })
  try {
    extract(bytes, tmp)
    const meta = read(join(tmp, 'app', 'content.json'), null)
    if (meta?.version !== manifest.version || !existsSync(join(tmp, 'app', 'bun', 'index.js')))
      throw new Error('the archive is incomplete')
    rmSync(dest, { recursive: true, force: true })
    renameSync(tmp, dest)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

function prune(versions, keep) {
  try {
    for (const d of readdirSync(versions))
      if (!keep.has(d) && !d.endsWith('.tmp')) rmSync(join(versions, d), { recursive: true, force: true })
  } catch {}
}
