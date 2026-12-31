// Relays in words: what the daemon's GET /api/relays says, as the lines the Relays page shows. Pure (no canvas), so it is tested alone.

/** What the Relays page needs of the daemon: its control API level (/api/daemon -> apiLevel). An older daemon keeps the Routines and Connectors pages. */
export const RELAYS_API = 5

/** Which tab an old or new page name opens, or null when it is not one of them. `tab` is what open_page may add ("relays" | "apps"). */
export function relayTab(page, tab = '') {
  const p = String(page || '').toLowerCase()
  if (!['relays', 'routines', 'connectors'].includes(p)) return null
  if (tab === 'apps' || tab === 'relays') return tab
  return p === 'connectors' ? 'apps' : 'relays'
}

const RED = '#e5534b'
const AMBER = '#d99a1f'
const GREEN = '#3fb97a'
const GREY = '#55534e'
const BLUE = '#4f86e8'

/** A relay's colour: red when its last run failed or it cannot be read, amber when an app is missing, green when it is on. */
export const relayColour = (r) =>
  r.state === 'failing' || r.state === 'broken' ? RED : r.state === 'needs_app' ? AMBER : r.on ? GREEN : GREY

/** What a run answered, as plain words: a string that was kept as JSON loses its quotes, and nothing is said as nothing. */
export function plainResult(v) {
  const t = String(v ?? '').trim()
  if (!t || t === 'null' || t === '""') return ''
  if (t[0] !== '"') return t.replace(/\s+/g, ' ')
  try {
    return String(JSON.parse(t)).replace(/\s+/g, ' ').trim()
  } catch {
    return t.slice(1).replace(/\\n/g, ' ').replace(/\s+/g, ' ') // cut short by the daemon: the closing quote is gone
  }
}

/** A time from now, in words: "in 3h", "5m ago". '' when it is not a time. */
export function fromNow(iso, now = Date.now()) {
  const t = Date.parse(iso || '')
  if (!t) return ''
  const m = Math.round(Math.abs(t - now) / 60000),
    n = m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`
  if (m < 1) return t > now ? 'in a moment' : 'just now'
  return t > now ? `in ${n}` : `${n} ago`
}

const cap = (t) => String(t).replace(/^./, (c) => c.toUpperCase())

/** When it runs: "Daily 08:00 · next in 3h", "Off · daily 08:00", "By hand". */
export function whenLine(r, now = Date.now()) {
  const when = r.when || 'no schedule'
  if (!r.on) return `Off · ${when}`
  const next = fromNow(r.nextRun, now)
  return `${cap(when)}${next ? ` · next ${next}` : ''}`
}

/** How the last run went: "Worked 2h ago: 3 new issues", "Failed 5m ago: …", "Has not run yet". */
export function lastLine(r, now = Date.now()) {
  const l = r.last
  if (!l) return 'Has not run yet'
  const at = fromNow(l.finishedAt || l.startedAt, now),
    said = plainResult(l.result),
    how = l.status === 'ok' ? 'Worked' : l.status === 'error' ? 'Failed' : cap(l.status || 'ran')
  return `${how}${at ? ` ${at}` : ''}${said ? `: ${said}` : ''}`
}

const APP = {
  connected: ['Connected', GREEN],
  connecting: ['Connecting…', BLUE],
  failed: ['Could not connect', RED],
  disconnected: ['Disconnected', GREY],
  missing: ['Not connected', AMBER],
}
/** An app's status: [words, colour]. One of Zod's own apps has no status. */
export const appStatus = (a) => (a.kind === 'builtin' ? ["Zod's own", GREY] : APP[a.status] || ['Not connected', GREY])

/** The composer's count: "3 relays on", with how many need a look. '' when none is on. */
export function countLine(counts) {
  const n = counts?.on || 0
  return n ? `${n} relay${n === 1 ? '' : 's'} on` : ''
}

const CALLS =
  /\bzod\.call\(\s*['"`]([\w-]+)['"`]|(?:^|[^\w.])tool\(\s*['"`]([\w-]+)['"`]|\bzod\.([a-z]\w*)\.([a-z]\w*)\s*\(/gi

/** A relay's steps, read from its script: the tools it calls, in the order they are written, as { app, does }. [] when none can be read off it. */
export function stepsOf(source, apps = []) {
  const code = String(source || '')
    .split('\n')
    .filter((l) => !/^\s*(\/\/|#)/.test(l))
    .join('\n')
  const out = []
  for (const m of code.matchAll(CALLS)) {
    const name = m[1] || m[2] || `${m[3]}_${m[4]}`,
      cut = name.includes('__') ? name.indexOf('__') : name.indexOf('_'),
      id = cut > 0 ? name.slice(0, cut) : '',
      does = (cut > 0 ? name.slice(cut) : name).replace(/[_-]+/g, ' ').trim(),
      step = { app: apps.find((a) => a.id === id)?.name || cap(id), does }
    const last = out.at(-1)
    if (last?.app !== step.app || last?.does !== step.does) out.push(step)
  }
  return out
}

/** The relays in the shape the rest of the window reads routines in (the status line, the @ list, the views a model composes). */
export const routinesFromRelays = (relays) =>
  (relays || []).map((r) => ({
    id: r.id,
    title: r.title || r.id,
    goal: r.what || '',
    mode: r.schedule?.mode || 'manual',
    time: r.schedule?.time || '',
    days: r.schedule?.days || [],
    script: '',
    on: !!r.on,
    builtin: false,
    grants: [],
    status: r.last?.status === 'error' ? 'error' : r.last ? 'done' : 'idle',
    lastRunAt: r.last?.startedAt || null,
    nextRunAt: r.nextRun || null,
    lastResult: r.last?.result || '',
  }))
