// The daemon's hub sidecar: started by `zod-daemon` with Bun, configured by environment, never by hand.
//   ZOD_HUB_DIR     the daemon's hub folder (files in <dir>/files, the model keys in <dir>/secrets.json)
//   ZOD_HUB_TOKEN   what the daemon presents on every call
//   ZOD_DAEMON_URL / ZOD_DAEMON_TOKEN   how the hub's tool calls reach the daemon
//   ZOD_HUB_VERSION the daemon's version; ZOD_HUB_WAIT_MS optional
// It prints one line, `ZOD_HUB_READY <port>`, when it listens, and stops when its input closes (the daemon went away).
import { join } from 'node:path'
import { createHubHost } from './host.js'
import { serveHub } from './server.js'

const env = process.env
const dir = env.ZOD_HUB_DIR
const token = env.ZOD_HUB_TOKEN || ''
if (!dir || token.length < 16) {
  process.stderr.write('ZOD_HUB_DIR and ZOD_HUB_TOKEN are needed: this is started by zod-daemon\n')
  process.exit(2)
}
const host = createHubHost({
  dir: join(dir, 'files'),
  secretsFile: join(dir, 'secrets.json'),
  daemon: { url: env.ZOD_DAEMON_URL || '', token: env.ZOD_DAEMON_TOKEN || '' },
  version: env.ZOD_HUB_VERSION || '0.0.0',
  waitMs: Number(env.ZOD_HUB_WAIT_MS) || undefined, // how long a poll waits for the next ask (tests shorten it)
  notify: (title, body) => process.stdout.write(`ZOD_HUB_NOTIFY ${JSON.stringify({ title, body })}\n`), // the daemon shows it on the desktop
})
await host.ready()
const server = serveHub({ host, token })
process.stdout.write(`ZOD_HUB_READY ${server.port}\n`)
// the daemon is the parent: when its end of our input closes, so do we
process.stdin.on('end', () => process.exit(0))
process.stdin.resume()
