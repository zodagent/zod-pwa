// What Zod is doing right now, in one line of present-tense words, worked out from what is really there (the reply's rows, a question waiting, the words coming in).
// Pure: no drawing and no state of its own, so it can be tested. The canvas side (statusLive.js) gathers the input.
import { decisionHead, sourceOf } from './decisionParse.js'
import { toolVerb } from './toolWords.js'

/** "11m 24s", "24s", "1h 2m": how long, for a line that counts up. */
export function fmtElapsed(ms) {
  const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
}

const IRREGULAR = {
  Ran: 'Running',
  Read: 'Reading',
  Took: 'Taking',
  Went: 'Going',
  Wrote: 'Writing',
  Put: 'Putting',
  Forgot: 'Forgetting',
  Kept: 'Keeping',
  Made: 'Making',
  Plan: 'Running a plan:',
}

/** "Cleared the notifications" -> "Clearing the notifications": the first word of a tool's words in the present tense. */
export function gerund(phrase) {
  const [w, ...rest] = String(phrase || '').split(' ')
  const now = IRREGULAR[w] || (/ed$/.test(w) ? `${w.slice(0, -2)}ing` : w)
  return [now, ...rest].join(' ')
}

const lower = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s)
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s)

/** The words of a call in the present tense: "Going to github.com", "Looking at the screen". */
export function doingOf(row) {
  const v = toolVerb(row)
  return clip(gerund(`${v.verb} ${v.subj}`.trim()), 120)
}

/** What a decision row just announced, as what is going on now. */
function decisionNow(row) {
  const a = row.args || {}
  const text = String(a.decision == null ? '' : a.decision).split('\n')[0]
  const src = sourceOf(a)
  if (src === 'local') return { phase: 'decide', text: 'Deciding what comes next', src }
  const args = /arguments of ([\w.-]+)/.exec(text)
  if (args) return { phase: 'write', text: `Writing the arguments of ${args[1]}`, src: 'chat' }
  if (/^Writing the reply|^The whole reply/.test(text))
    return { phase: 'write', text: 'Writing the reply', src: 'chat' }
  if (/^Consulting the chat model/.test(text)) return { phase: 'write', text: 'Asking the chat model', src: 'chat' }
  const chose = /^Chose (?:to )?([\w.-]+)/.exec(text)
  if (chose)
    return { phase: 'decide', text: chose[1] === 'answer' ? 'Deciding to answer' : `Choosing ${chose[1]}`, src }
  const again = /looking again at (.+)$/i.exec(text)
  if (again) return { phase: 'decide', text: clip(`Looking again at ${again[1]}`, 100), src }
  return { phase: 'decide', text: clip(decisionHead(a).subj || 'Deciding', 100), src }
}

/**
 * The line for a chat that is working, or null when it is not.
 * @param {{ now: number, since?: number, running: boolean, waiting?: { text?: string } | null, tools?: any[], typing?: boolean }} i
 * @returns {{ phase: 'think'|'decide'|'tool'|'write'|'wait'|'fail', text: string, since: number, src?: string } | null}
 */
export function statusOf(i) {
  if (!i.running) return null
  const since = i.since || i.now
  const out = (phase, text, src) => ({ phase, text, since, ...(src ? { src } : {}) })
  if (i.waiting) {
    const what = String(i.waiting.text || '')
      .replace(/^Allow\s+/i, '')
      .replace(/\?\s*(\(.*\))?\s*$/, '')
      .trim()
    return out('wait', what ? clip(`Waiting for your OK: ${what}`, 120) : 'Waiting for your OK')
  }
  const rows = i.tools || []
  const calls = rows.filter((r) => r.name !== 'decision')
  const live = [...calls].reverse().find((r) => r.status === 'running')
  if (live) return out('tool', doingOf(live))
  if (i.typing) return out('write', 'Writing the reply', 'chat')
  const last = rows.at(-1)
  if (last?.name === 'decision') {
    const d = decisionNow(last)
    return out(d.phase, d.text, d.src)
  }
  if (last)
    return last.status === 'error'
      ? out('fail', 'That did not work: trying another way')
      : out('decide', 'Deciding the next step', 'decision')
  return out('think', 'Thinking')
}

/** The last few finished steps, in words, for the line's details: [{ text, ok, ms }]. */
export function recentSteps(tools, n = 5) {
  return (tools || [])
    .filter((r) => r.name !== 'decision' && r.status !== 'running')
    .slice(-n)
    .map((r) => {
      const v = toolVerb(r)
      return { text: clip(`${v.verb} ${v.subj}`.trim(), 110), ok: r.status !== 'error', ms: Number(r.durationMs) || 0 }
    })
}

/** "Zod is reading the page": a status as a sentence about Zod. */
export const sentence = (s) => `Zod is ${lower(s.text.replace(/^Waiting for your OK.*/, 'waiting for your OK'))}`

/**
 * Everything Zod is doing, as one line for the sidebar: the chat that needs the person first, else the one open now, then how many others work.
 * @param {{ chats: { id: string, status: any }[], routines?: string[], update?: string }} i  chats: the ones working, the open one first
 * @returns {{ phase: string, text: string, since: number, id?: string } | null}
 */
export function overall(i) {
  const chats = i.chats || []
  const first = chats.find((c) => c.status.phase === 'wait') || chats[0]
  const extra = (n, one, many) => (n > 0 ? ` · ${n} ${n === 1 ? one : many}` : '')
  if (first) {
    const others = chats.length - 1
    return {
      phase: first.status.phase,
      since: first.status.since,
      id: first.id,
      text: `${sentence(first.status)}${extra(others, 'other chat', 'other chats')}${extra((i.routines || []).length, 'routine', 'routines')}`,
    }
  }
  const rs = i.routines || []
  if (rs.length)
    return {
      phase: 'tool',
      since: 0,
      text:
        rs.length === 1 ? `Zod is running the routine “${clip(rs[0], 40)}”` : `Zod is running ${rs.length} routines`,
    }
  if (i.update) return { phase: 'tool', since: 0, text: i.update }
  return null
}
