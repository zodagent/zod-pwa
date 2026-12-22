// This version's section of CHANGELOG.md: the release notes on GitHub, the website's changelog and the update card all show this text.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT } from './paths.js'

export function changelogOf(v) {
  try {
    const md = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf-8')
    const at = md.search(new RegExp(`^## \\[${v.replace(/\./g, '\\.')}\\][^\\n]*$`, 'm'))
    if (at < 0) return ''
    const rest = md.slice(at).replace(/^[^\n]*\n/, '')
    const next = rest.search(/^## /m)
    return (next < 0 ? rest : rest.slice(0, next)).trim()
  } catch {
    return ''
  }
}
