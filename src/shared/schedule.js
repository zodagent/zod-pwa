const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

function fmt(ts) {
  return new Date(ts).toLocaleString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
}

// Parse an "HH:MM" schedule time into usable numbers. Anything unparseable
// (empty, "abc", "25:99") falls back to 09:00 rather than producing NaN —
// NaN reached setHours(), which made the daily branch return NaN (a cron that
// never fires) and the weekly branch spin forever on an Invalid Date.
function parseHm(value) {
  const parts = String(value == null ? '' : value).split(':')
  let h = parseInt(parts[0], 10)
  let m = parseInt(parts[1], 10)
  if (!Number.isFinite(h) || h < 0 || h > 23) h = 9
  if (!Number.isFinite(m) || m < 0 || m > 59) m = 0
  return [h, m]
}

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]
const dayNo = (n) => (((parseInt(n, 10) || 0) % 7) + 7) % 7
// The week days a clock schedule runs on (0 = Sunday): every day for daily, Monday to Friday for weekdays, and for weekly the
// chosen `days` (or, on a record from before, its single `weekday`). null when the schedule has no days (once, interval, ...).
export function activeDays(cron) {
  if (cron?.mode === 'daily') return ALL_DAYS
  if (cron?.mode === 'weekdays') return [1, 2, 3, 4, 5]
  if (cron?.mode !== 'weekly') return null
  const picked = Array.isArray(cron.days) ? [...new Set(cron.days.map(dayNo))].sort((x, y) => x - y) : []
  return picked.length ? picked : [dayNo(cron.weekday)]
}
// the stored mode that names a set of days: every day is daily, Monday to Friday is weekdays, anything else is weekly
export function modeForDays(days) {
  const set = [...new Set((days || []).map(dayNo))].sort((x, y) => x - y)
  if (set.length === 7) return 'daily'
  if (set.join() === '1,2,3,4,5') return 'weekdays'
  return 'weekly'
}

// the day of month (1-31) a monthly schedule falls on in month `mo` (0-11, may overflow into the next year) of year `y`
function monthlyDay(y, mo, cron) {
  const last = new Date(y, mo + 1, 0).getDate()
  const nth = parseInt(cron.nth, 10)
  if (nth) {
    const wd = dayNo(cron.weekday)
    if (nth < 0) {
      const lastWd = new Date(y, mo, last).getDay()
      return last - ((lastWd - wd + 7) % 7)
    }
    const firstWd = new Date(y, mo, 1).getDay()
    return Math.min(last, 1 + ((wd - firstWd + 7) % 7) + (Math.min(nth, 4) - 1) * 7)
  }
  return Math.min(last, Math.max(1, parseInt(cron.dom, 10) || 1))
}

// the next time a monthly schedule fires after `now`, looking at this month and the next two
function nextMonthly(cron, now) {
  const [h, m] = parseHm(cron.time || '09:00')
  const start = new Date(now)
  for (let add = 0; add < 3; add++) {
    const y = start.getFullYear()
    const mo = start.getMonth() + add
    const at = new Date(y, mo, monthlyDay(y, mo, cron), h, m, 0, 0).getTime()
    if (Number.isFinite(at) && at > now) return at
  }
  return null
}

// ── The words a schedule is written in: "weekdays 09:00", "every 15 min", "monthly on the 15th at 08:00", "once 2026-12-01 09:00", "by hand" ──
const NTH = { first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, last: -1 }
// monthly: "monthly at 08:00" (the 1st), "monthly on the 15th at 08:00", "first monday of the month at 08:00", "last friday of each month"
function parseMonthly(t) {
  const monthWords = /^(monthly|every month|each month|once a month)\b|\b(of (the|each|every) month|every month)\b/
  const nthDay = /\b(first|1st|second|2nd|third|3rd|fourth|4th|last)\s+(sun|mon|tue|wed|thu|fri|sat)[a-z]*/.exec(t)
  const lead = /^(the\s+)?(first|1st|second|2nd|third|3rd|fourth|4th|last)\s+(sun|mon|tue|wed|thu|fri|sat)/.test(t)
  if (!monthWords.test(t) && !lead) return null
  const time = (/(\d{1,2}:\d{2})\s*$/.exec(t) || [])[1]
  const clock = time ? { time: time.padStart(5, '0') } : {}
  if (nthDay) return { mode: 'monthly', nth: NTH[nthDay[1]], weekday: DAY_NAMES.indexOf(nthDay[2]), ...clock }
  const dm = /\b(\d{1,2})(?:st|nd|rd|th)?\b(?!:)/.exec(t.replace(/\d{1,2}:\d{2}/, ''))
  return { mode: 'monthly', dom: dm ? Math.min(31, Math.max(1, +dm[1])) : 1, ...clock }
}

const DAY_WORD = /^(sun|mon|tues?|wed|thu(rs?)?|fri|sat)(day|days)?s?$/
// "daily", "weekdays", "mon, wed": the week days, or null. A word that is not a day ("fortnightly", "mondayish") makes it not a
// schedule, rather than quietly becoming Monday.
function parseDays(words) {
  if (/^(daily|every ?day|each day)$/.test(words)) return ALL_DAYS
  if (/^weekdays?$/.test(words)) return [1, 2, 3, 4, 5]
  const picked = words
    .split(/[\s,]+|and/)
    .filter((w) => w && !['on', 'every', 'each'].includes(w))
    .map((w) => (DAY_WORD.test(w) ? DAY_NAMES.indexOf(w.slice(0, 3)) : -1))
  return picked.length && picked.every((d) => d >= 0) ? [...new Set(picked)].sort((a, b) => a - b) : null
}

export function parseSchedule(text) {
  const t = String(text || '')
    .trim()
    .toLowerCase()
  if (!t) return null
  if (/^(by hand|manual|manually)$/.test(t)) return { mode: 'manual' }
  let m = /^once\s+(\d{4}-\d{2}-\d{2})(?:[ t](\d{1,2}:\d{2}))?$/.exec(t)
  if (m) return { mode: 'once', datetime: `${m[1]}T${(m[2] || '09:00').padStart(5, '0')}` }
  m = /^every\s+(\d+)\s*(s|sec|secs|seconds?|m|min|mins|minutes?|h|hrs?|hours?|d|days?)$/.exec(t)
  if (m) {
    const u = m[2][0]
    return {
      mode: 'interval',
      intervalSec: Math.max(60, +m[1] * (u === 'd' ? 86400 : u === 'h' ? 3600 : u === 'm' ? 60 : 1)),
    }
  }
  const monthly = parseMonthly(t)
  if (monthly) return monthly
  m = /^(.*?)(?:\s+at\s+|\s+)?(\d{1,2}:\d{2})?$/.exec(t)
  const days = parseDays((m?.[1] || '').trim())
  if (!days) return null
  const out = { mode: 'weekly', days }
  if (m[2]) out.time = m[2].padStart(5, '0')
  return out
}

export function computeNextRun(cron, now = Date.now()) {
  switch (cron.mode) {
    case 'once': {
      const t = cron.datetime ? new Date(cron.datetime).getTime() : NaN
      return isNaN(t) ? null : t
    }
    case 'interval': {
      const sec = Math.max(1, parseInt(cron.intervalSec, 10) || 60)
      return (cron.lastRunAt || now) + sec * 1000
    }
    // daily, weekdays and weekly are one thing: a time on some days (activeDays says which)
    case 'daily':
    case 'weekdays':
    case 'weekly': {
      const days = activeDays(cron)
      const [h, m] = parseHm(cron.time || '09:00')
      const next = new Date(now)
      next.setHours(h, m, 0, 0)
      // Bounded scan: a week is always enough to reach one of the days, and the cap means a bad date can never spin this loop forever.
      for (let i = 0; i < 8 && (!days.includes(next.getDay()) || next.getTime() <= now); i++)
        next.setDate(next.getDate() + 1)
      const t = next.getTime()
      return Number.isFinite(t) ? t : null
    }
    // a day of the month (dom: 1-31, a short month runs on its last day) or the nth weekday of it (nth 1-4 or -1 = last, weekday 0-6)
    case 'monthly':
      return nextMonthly(cron, now)
    // a routine run by hand only: it has no next time
    case 'manual':
      return null
    default:
      return null
  }
}

function humanizeInterval(sec) {
  sec = Math.max(1, parseInt(sec, 10) || 60)
  if (sec < 60) return `${sec} sec`
  if (sec < 3600) {
    const m = Math.round(sec / 60)
    return `${m} min`
  }
  const h = Math.round(sec / 3600)
  return `${h} h`
}

export function scheduleSummary(cron) {
  switch (cron.mode) {
    case 'once': {
      const t = cron.datetime ? new Date(cron.datetime).getTime() : NaN
      return isNaN(t) ? 'Once, at a time you pick' : `Once \u00b7 ${fmt(t)}`
    }
    case 'interval':
      return `Every ${humanizeInterval(cron.intervalSec)}`
    case 'daily':
      return `Daily at ${cron.time || '09:00'}`
    case 'weekdays':
      return `Weekdays at ${cron.time || '09:00'}`
    case 'weekly': {
      const days = activeDays(cron)
      const names = days.length === 1 ? WEEKDAYS[days[0]] : days.map((d) => WEEKDAYS[d].slice(0, 3)).join(', ')
      return `${names} at ${cron.time || '09:00'}`
    }
    case 'monthly': {
      const nth = parseInt(cron.nth, 10)
      const ord = ['', 'first', 'second', 'third', 'fourth'][nth] || (nth < 0 ? 'last' : '')
      const day = nth
        ? `${ord} ${WEEKDAYS[dayNo(cron.weekday)]}`
        : `day ${Math.min(31, Math.max(1, parseInt(cron.dom, 10) || 1))}`
      return `Monthly, ${day} at ${cron.time || '09:00'}`
    }
    case 'manual':
      return 'By hand'
    default:
      return ''
  }
}

function formatNextRun(cron) {
  if (cron.status === 'running') return 'Running\u2026'
  if (!cron.enabled) return 'Disabled'
  if (cron.mode === 'once' && cron.nextRunAt && cron.nextRunAt < Date.now()) return '\u2014'
  if (!cron.nextRunAt) return '\u2014'
  return fmt(cron.nextRunAt)
}

function formatLastRun(cron) {
  if (!cron.lastRunAt) return '\u2014'
  return fmt(cron.lastRunAt)
}

if (typeof window !== 'undefined') {
  window.scheduleSummary = scheduleSummary
  window.formatNextRun = formatNextRun
  window.formatLastRun = formatLastRun
}
