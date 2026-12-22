// Builds the CONTENT update: the app's code (server, UI, workers, wallpapers) as one signed archive that every installed app on every
// system downloads and runs in place of what it shipped with (src/server/desktop/content.js). It does not depend on the system it is built on,
// so it is built and uploaded from one machine (the Linux release machine); Windows and macOS apps just pick it up.
//
//   artifacts/zod-content.bin                the archive, encrypted (a public releases repo must not hold readable code) (app/bun/*.js, app/views/mainview/*, app/content.json)
//   artifacts/zod-content.json               { format, version, shellMin, file, size, sha256, signature }
//
// `--check` (CI): build the same bundles into a temp folder and verify them, without the web build, the keys or any output.
// Signing key: ZOD_CONTENT_KEY (PEM text) or ~/.zod/content-signing.pem (made once; only its public half is in the repo).
// `shellMin` is package.json "contentShellMin": the oldest installed shell this code runs on. Raise it when the code starts to need something
// new from the native shell (a new window feature, a new Electrobun API): older installs then get the full installer update instead.
import { createHash, createPrivateKey, sign } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { build as bunBuild } from 'bun'
import { sealBytes, secretKey, signedText } from '../src/server/desktop/content.js'
import { WORKERS } from './lib/build-workers.mjs'
import { changelogOf } from './lib/changelog.js'
import { ARTIFACTS, ensureArtifacts, pkg, ROOT, run } from './platform/common.mjs'

// the server is built without Electrobun's modules: the shell that starts it hands them over (src/server/shell.js)
const SHELL_NAMES = ['BrowserView', 'BrowserWindow', 'Tray', 'Utils', 'Updater']
const shellPlugin = {
  name: 'zod-shell',
  setup(b) {
    b.onResolve({ filter: /^electrobun\/bun$/ }, () => ({ path: 'zod-shell', namespace: 'zod-shell' }))
    b.onLoad({ filter: /.*/, namespace: 'zod-shell' }, () => ({
      contents: `const s = globalThis.__zodShell;\n${SHELL_NAMES.map((n) => `export const ${n} = s.${n};`).join('\n')}\nexport default s;`,
      loader: 'js',
    }))
  },
}

async function bundle(opts) {
  const res = await bunBuild(opts)
  if (!res.success) throw new Error(res.logs.map((l) => l.message).join('\n'))
}

/** Is the signing key here? Only the release machine has it: a CI runner does not, and then publishes installers without content. */
export const hasKey = () => !!process.env.ZOD_CONTENT_KEY || existsSync(join(homedir(), '.zod', 'content-signing.pem'))

/** The archive's encryption key (hex): ZOD_CONTENT_SECRET, or ~/.zod/content-encryption.key (its masked copy is in the app: content-key.js). */
const secret = () => {
  const hex = (
    process.env.ZOD_CONTENT_SECRET ||
    (existsSync(join(homedir(), '.zod', 'content-encryption.key'))
      ? readFileSync(join(homedir(), '.zod', 'content-encryption.key'), 'utf8')
      : '')
  ).trim()
  if (!/^[0-9a-f]{64}$/.test(hex))
    throw new Error('no encryption key: ~/.zod/content-encryption.key (64 hex characters) or ZOD_CONTENT_SECRET')
  if (!secretKey().equals(Buffer.from(hex, 'hex')))
    throw new Error('that encryption key is not the one the app carries (src/server/desktop/content-key.js)')
  return Buffer.from(hex, 'hex')
}

const privateKey = () => {
  const pem =
    process.env.ZOD_CONTENT_KEY ||
    (existsSync(join(homedir(), '.zod', 'content-signing.pem'))
      ? readFileSync(join(homedir(), '.zod', 'content-signing.pem'), 'utf8')
      : '')
  if (!pem)
    throw new Error(
      'no signing key: put it in ~/.zod/content-signing.pem or ZOD_CONTENT_KEY (bun run content:key makes one)',
    )
  return createPrivateKey(pem)
}

export async function buildContent({ web = true, check = false } = {}) {
  const { version } = pkg()
  const shellMin = pkg().contentShellMin
  if (!/^\d+\.\d+\.\d+$/.test(String(shellMin)))
    throw new Error('package.json needs "contentShellMin" (the oldest shell this code runs on)')
  const key = check ? null : privateKey() // a check (CI) needs no keys: it only proves the content builds
  if (!check) ensureArtifacts()
  if (web) run('bun', ['run', 'build'])
  const stage = join(ROOT, '.build-cache', 'content')
  const app = join(stage, 'app')
  rmSync(stage, { recursive: true, force: true })
  mkdirSync(join(app, 'bun'), { recursive: true })
  await bundle({
    entrypoints: [join(ROOT, 'src/server/main.js')],
    outdir: join(app, 'bun'),
    naming: 'index.js',
    target: 'bun',
    minify: true, // no readable names or layout in what is downloaded
    plugins: [shellPlugin],
  })
  await bundle({
    entrypoints: WORKERS.map((w) => join(ROOT, 'src/server', w)),
    outdir: join(app, 'bun'),
    naming: '[name].js',
    target: 'bun',
    plugins: [shellPlugin],
  })
  const views = join(app, 'views', 'mainview')
  cpSync(join(ROOT, 'dist-desktop'), views, { recursive: true })
  await bundle({
    entrypoints: [join(ROOT, 'src/server/desktop/electrobun-webview-bridge.js')],
    outdir: views,
    naming: 'electrobun-webview-bridge.js',
    target: 'browser',
  })
  writeFileSync(join(app, 'content.json'), JSON.stringify({ version, shellMin }))
  if (check) {
    // what a shell needs to start this content: the server, the workers, the UI and the bridge, and no raw Electrobun import left in the server
    const must = [
      'bun/index.js',
      'bun/chat-worker.js',
      'bun/script-worker.js',
      'views/mainview/index.html',
      'views/mainview/electrobun-webview-bridge.js',
    ]
    const missing = must.filter((f) => !existsSync(join(app, f)))
    if (missing.length) throw new Error(`the content is missing: ${missing.join(', ')}`)
    if (/from\s*["']electrobun\/bun["']/.test(readFileSync(join(app, 'bun', 'index.js'), 'utf8')))
      throw new Error('the content imports electrobun/bun directly: it must come from the shell (see shellPlugin)')
    rmSync(stage, { recursive: true, force: true })
    return []
  }

  const file = 'zod-content.bin'
  const plain = join(stage, 'content.tar.gz')
  run('tar', ['-czf', plain, '-C', stage, 'app'])
  const bytes = sealBytes(readFileSync(plain), secret())
  writeFileSync(join(ARTIFACTS, file), bytes)
  const manifest = {
    format: 1,
    version,
    shellMin,
    notes: changelogOf(version),
    file,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  }
  manifest.signature = sign(null, Buffer.from(signedText(manifest)), key).toString('base64')
  writeFileSync(join(ARTIFACTS, 'zod-content.json'), `${JSON.stringify(manifest, null, 2)}\n`)
  rmSync(stage, { recursive: true, force: true })
  return [file, 'zod-content.json']
}

if (import.meta.main) {
  const check = process.argv.includes('--check')
  const files = await buildContent({ web: !process.argv.includes('--no-web'), check })
  console.log(
    check ? 'content builds: server, workers, UI and bridge are all there' : `content built: ${files.join(', ')}`,
  )
}
