// The version and the changelog of a release (release.mjs): text in, text out, so it can be tested.

export const LEVELS = ['patch', 'minor', 'major']

const parts = (v) => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v))
  if (!m) throw new Error(`"${v}" is not a version like 4.3.0`)
  return m.slice(1).map(Number)
}

/** Whether version a is later than b. */
export function newer(a, b) {
  const x = parts(a)
  const y = parts(b)
  const i = x.findIndex((n, k) => n !== y[k])
  return i >= 0 && x[i] > y[i]
}

/** The version after `now`: 'patch' | 'minor' | 'major', or the version itself, which has to be later. */
export function nextVersion(now, want = 'patch') {
  const [a, b, c] = parts(now)
  if (want === 'major') return `${a + 1}.0.0`
  if (want === 'minor') return `${a}.${b + 1}.0`
  if (want === 'patch') return `${a}.${b}.${c + 1}`
  if (!newer(want, now)) throw new Error(`${want} is not later than ${now}`)
  return want
}

/** The changelog with a section for `version`. One that is there is kept; "## [Unreleased]" becomes it; with neither, it lists the commits' first lines. */
export function withSection(log, version, date, subjects) {
  if (log.includes(`\n## [${version}]`)) return log
  const head = `## [${version}] — ${date}`
  if (/^## \[Unreleased\].*$/im.test(log)) return log.replace(/^## \[Unreleased\].*$/im, () => head)
  const items = subjects.length ? subjects : ['Small fixes.']
  const section = `${head}\n\n${items.map((s) => `- ${s}`).join('\n')}\n\n`
  const at = log.search(/^## \[/m)
  return at < 0 ? `${log.trimEnd()}\n\n${section}` : log.slice(0, at) + section + log.slice(at)
}

/** What the changelog says of one version, without its heading. */
export function sectionOf(log, version) {
  const from = log.split(`\n## [${version}]`)[1] || ''
  return from
    .split('\n')
    .slice(1)
    .join('\n')
    .split(/^## \[/m)[0]
    .trim()
}
