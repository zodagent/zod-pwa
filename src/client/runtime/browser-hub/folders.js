// Browsing this computer's folders (the folder picker): the browser cannot see the disk, so the Zod daemon lists them (its fs_list tool).
const NEEDS_DAEMON =
  'Browsing folders needs the Zod daemon on your computer. Install it from https://www.zodagent.com/resources/download and pair it in Settings.'
const SEP = /[\\/]/

/** The folder above a path, or '' at the top. */
export function parentOf(p) {
  const s = String(p).replace(/[\\/]+$/, '')
  const i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'))
  if (i < 0) return ''
  if (i === 0) return s.length > 1 ? '/' : ''
  return /^[A-Za-z]:$/.test(s.slice(0, i)) ? `${s.slice(0, i)}\\` : s.slice(0, i)
}

export function createFolders({ link }) {
  let home = ''
  const list = async (path) => {
    const r = await link.call('fs_list', { path })
    if (!r.ok) throw new Error(r.text || 'the daemon could not read that folder')
    return JSON.parse(r.text)
  }
  /** { ok, path, home, parent, dirs } for ?path= (empty is the home folder). */
  async function browse(search = '') {
    if (!link.paired()) return { ok: false, error: NEEDS_DAEMON }
    const want = new URLSearchParams(search).get('path') || ''
    try {
      const j = await list(want || '~')
      if (!home) home = want ? (await list('~')).path : j.path
      const dirs = (j.entries || [])
        .filter((e) => e.type === 'dir' && !e.name.startsWith('.') && !SEP.test(e.name))
        .map((e) => e.name)
      return { ok: true, path: j.path, home, parent: parentOf(j.path), dirs }
    } catch (e) {
      return { ok: false, error: String(e?.message || e).slice(0, 200) }
    }
  }
  return { browse }
}
