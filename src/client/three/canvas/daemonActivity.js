// What the daemon is doing, as the app sees it: the MCP clients connected to it (Claude Code and the like) and the tool calls they made lately.
// Pure (no drawing, no timers of its own, the network and the clock are handed in), so it can be tested. settingsDaemon.js runs it, chatDaemon.js draws it.
// The daemon's side is GET /api/daemon/activity?since=N&limit=100 (the hub proxies it): { ok, seq, now, items: [{ seq, t, tool, client, session, ok, ms, error?, via? }],
// clients: [{ id, name, version, since, last, calls, active }] }. A daemon that is too old to have it answers 404: the card then says so, it is not an error.

export const KEEP = 50 // calls kept
export const SHOWN = 8 // calls drawn
const FAST = 2000 // asked this often while something is happening
const SLOW = 10000 // ... and this often when nothing changes (or after an error)
const ABSENT = 60000 // a daemon without the feed is asked again this rarely (it may be updated)
const QUIET_AFTER = 3 // unchanged answers in a row before it slows down
export const PULSE_MS = 10000 // a client that called within this long makes the plug pulse
const ACTIVE_MS = 60000 // "active now"
const NOTE_EVERY = 30000 // a failed call raises at most one notification this often
const GONE = 'The daemon did not answer the activity feed.'

/** The daemon's clock now, as far as we can tell. */
const daemonNow = (s, t) => t + (s.skew || 0)

/** Did any client call in the last 10 s? */
export function isPulsing(s, t) {
  return s.clients.some((c) => daemonNow(s, t) - Number(c.last || 0) < PULSE_MS)
}

/** Takes the new calls of an answer into s (the last 50 are kept). Returns how many were new. A counter that went back means the daemon started again: what we hold is another run's. */
function mergeItems(s, j) {
  const latest = Number.isFinite(j.seq) ? j.seq : s.seq
  if (latest < s.seq) {
    s.items = []
    s.seq = 0
    s.restart = true
  }
  const fresh = (Array.isArray(j.items) ? j.items : []).filter((it) => it && it.seq > s.seq)
  if (fresh.length) {
    s.items = [...s.items, ...fresh].slice(-KEEP)
    s.seq = Math.max(...fresh.map((it) => it.seq))
  }
  return fresh.length
}

/** The clients table of an answer, one per id; null when it is the one already held (sig is that one as text). */
function newClients(j, sig) {
  if (!Array.isArray(j.clients)) return null
  const byId = new Map()
  for (const c of j.clients) if (c && (c.id ?? c.name)) byId.set(c.id ?? c.name, c)
  const list = [...byId.values()]
  const text = JSON.stringify(list)
  return text === sig ? null : { list, sig: text }
}

/**
 * The feed: poll() asks the daemon once when due() says it is time. State: { seq, items (oldest first), clients, skew (daemon clock minus ours), loaded,
 * unsupported, error, pulse }. onChange() is called when what is drawn changed; onFail(item, count) when a new call failed (at most once per 30 s, and never for
 * what was already there at the first answer).
 */
export function createFeed({ fetchImpl, now = Date.now, onChange = () => {}, onFail = (_item, _count) => {} }) {
  const s = {
    seq: 0,
    items: [],
    clients: [],
    skew: 0,
    loaded: false,
    unsupported: false,
    error: '',
    pulse: false,
    quiet: 0,
    next: 0,
    busy: false,
    restart: false,
    lastNote: -Infinity,
  }
  let sig = ''

  /** Folds one answer in. Returns whether anything drawn changed. */
  function apply(j) {
    const t = now()
    s.skew = Number.isFinite(j.now) ? j.now - t : s.skew
    const fresh = mergeItems(s, j) // (first: it must run whatever the rest says)
    let changed = s.unsupported || !!s.error || !s.loaded || fresh > 0 || s.restart
    const c = newClients(j, sig)
    if (c) {
      sig = c.sig
      s.clients = c.list
      changed = true
    }
    s.unsupported = false
    s.error = ''
    const p = isPulsing(s, t)
    if (p !== s.pulse) {
      s.pulse = p
      changed = true
    }
    return changed
  }

  /** A new call that failed raises onFail, at most once per 30 s. */
  function failures(before) {
    const failed = s.items.filter((it) => it.seq > before && it.ok === false)
    const t = now()
    if (!failed.length || t - s.lastNote < NOTE_EVERY) return
    s.lastNote = t
    onFail(failed[0], failed.length)
  }

  /** One question and what its answer means: { changed, wait }. Throws when the daemon answers badly. */
  async function read() {
    const r = await fetchImpl(`/api/daemon/activity?since=${s.seq}&limit=100`)
    // an older daemon answers an unknown route with a 404 that carries no CORS headers: the browser cannot read it and the hub reports the daemon as not answering (409). The feed is
    // only asked while the daemon is running and paired, so both mean the same: this daemon has no activity feed yet.
    if (r.status === 404 || r.status === 409) {
      const changed = !s.unsupported || !!s.error
      s.unsupported = true
      s.error = ''
      return { changed, wait: ABSENT }
    }
    const j = await r.json().catch(() => null)
    if (!r.ok || !j || j.ok === false) throw new Error(GONE)
    const first = !s.loaded
    const before = s.seq
    const changed = apply(j)
    s.quiet = changed ? 0 : s.quiet + 1
    if (!first) failures(before)
    s.loaded = true
    return { changed, wait: s.quiet >= QUIET_AFTER ? SLOW : FAST }
  }

  return {
    state: s,
    /** True when it is time to ask again. */
    due: () => !s.busy && now() >= s.next,
    /** Asks the daemon once and folds in the answer; never throws. */
    async poll() {
      if (s.busy) return
      s.busy = true
      let out
      try {
        out = await read()
      } catch {
        out = { changed: s.error !== GONE, wait: SLOW }
        s.error = GONE
      }
      s.busy = false
      s.next = s.restart ? 0 : now() + out.wait // a daemon that started again is read at once
      s.restart = false
      if (out.changed) onChange()
    },
    /** Starts over (the daemon is another one, or the person disconnected). */
    reset() {
      Object.assign(s, { seq: 0, items: [], clients: [], loaded: false, unsupported: false, error: '' })
      Object.assign(s, { pulse: false, quiet: 0, next: 0, restart: false })
      sig = ''
    },
    /** Re-reads whether anything is pulsing (time passes without an answer). Returns true when that changed. */
    tickPulse() {
      const p = isPulsing(s, now())
      if (p === s.pulse) return false
      s.pulse = p
      onChange()
      return true
    },
  }
}

/** "just now", "12 s ago", "3 min ago", "2 h ago", "4 d ago". */
export function agoText(ms) {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 5) return 'just now'
  if (s < 60) return `${s} s ago`
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return `${Math.round(s / 86400)} d ago`
}

/** How long a call took: "40 ms", "1.2 s", "2 min 5 s". */
export function durText(ms) {
  const n = Number(ms)
  if (!Number.isFinite(n) || n < 0) return ''
  if (n < 1000) return `${Math.round(n)} ms`
  if (n < 60000) return `${(n / 1000).toFixed(n < 10000 ? 1 : 0)} s`
  return `${Math.floor(n / 60000)} min ${Math.round((n % 60000) / 1000)} s`
}

/** A time of day, "14:03:09", in this computer's zone. */
export function clockText(t) {
  const d = new Date(t)
  const p = (n) => String(n).padStart(2, '0')
  return Number.isNaN(d.getTime()) ? '' : `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** A label cut with an ellipsis until measure(label) fits in w. */
export function clipTo(label, w, measure) {
  let s = String(label ?? '')
  if (measure(s) <= w) return s
  while (s.length > 1 && measure(`${s}…`) > w) s = s.slice(0, -1)
  return s.length ? `${s.trimEnd()}…` : ''
}

const callsText = (n) => `${n || 0} ${n === 1 ? 'call' : 'calls'}`

/** One client for the card: its name, version, calls, whether it is active, and the words under it. */
function clientRow(c, at) {
  const active = !!c.active || at - Number(c.last || 0) < ACTIVE_MS
  const seen = c.last ? `last seen ${agoText(at - c.last)}` : 'not used yet'
  return {
    name: String(c.name || c.id || 'A client'),
    version: c.version ? String(c.version) : '',
    calls: Number(c.calls || 0),
    active,
    last: Number(c.last || 0),
    text: `${callsText(c.calls)} · ${active ? 'active now' : seen}`,
  }
}

/** One call for the card. */
function callRow(it) {
  const ok = it.ok !== false
  const took = Number.isFinite(it.ms) ? ` · ${durText(it.ms)}` : ''
  return {
    time: clockText(it.t),
    tool: String(it.tool || '?'),
    client: String(it.client || ''),
    ok,
    ms: it.ms,
    took: Number.isFinite(it.ms) ? durText(it.ms) : '',
    error: it.error ? String(it.error) : '',
    text: `${it.tool || '?'}${it.client ? ` · ${it.client}` : ''} · ${ok ? 'ok' : 'failed'}${took}`,
  }
}

/**
 * What the card shows: { status: 'loading' | 'absent' | 'ok', error, pulse, clients, calls }. Clients: the active ones first, then the most recent.
 * Calls: the last 8, newest first.
 */
export function feedView(s, t) {
  const at = daemonNow(s, t)
  return {
    status: s.unsupported ? 'absent' : s.loaded ? 'ok' : 'loading',
    error: s.error,
    pulse: s.pulse,
    clients: s.clients
      .map((c) => clientRow(c, at))
      .sort((a, b) => Number(b.active) - Number(a.active) || b.last - a.last),
    calls: s.items.slice(-SHOWN).reverse().map(callRow),
  }
}

/** The same in words for the model: who is connected and the last few calls. */
export function feedWords(s, t) {
  const v = feedView(s, t)
  if (v.status === 'absent') return 'Activity feed: this daemon version has none.'
  if (v.status === 'loading') return 'Activity feed: not read yet.'
  const who = v.clients.length
    ? v.clients.map((c) => `${c.name}${c.version ? ` ${c.version}` : ''} (${c.text})`).join('; ')
    : 'none connected'
  const last = v.calls
    .slice(0, 5)
    .map((c) => `${c.time} ${c.text}${c.error ? ` (${c.error.slice(0, 80)})` : ''}`)
    .join('; ')
  return `MCP clients: ${who}. Recent tool calls, newest first: ${last || 'none yet'}.`
}
