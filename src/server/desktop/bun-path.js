// The Bun that runs connectors. Zod itself runs on Bun, so its own executable is the one to use; when it is something else (a packaged
// shell around Bun, started from the desktop with no shell PATH), the first `bun` found on the PATH or where Bun installs itself.
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

let found = null
export const bunExe = () => {
  if (/^bun(\.exe)?$/i.test(basename(process.execPath))) return process.execPath
  if (found) return found
  const exe = process.platform === 'win32' ? 'bun.exe' : 'bun'
  const onPath = typeof Bun !== 'undefined' && Bun.which ? Bun.which('bun') : null
  const known = [join(homedir(), '.bun', 'bin', exe), '/opt/homebrew/bin/bun', '/usr/local/bin/bun', '/usr/bin/bun']
  return (found = onPath || known.find((p) => existsSync(p)) || 'bun')
}
