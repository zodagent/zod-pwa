// ── A routine is one JavaScript file ────────────────────────────────────────────────────────────────────────────────────────────
// workspace/routines/<id>.js holds ONE function expression, the same kind src/zod/routines holds, and its first line says when it runs and
// what it does:
//
//   // weekdays 09:00 — list late orders and save them
//   async (input) => { const rows = await zod.shop.orders_list({ status: 'late' }); return rows.length }
//
// `when` is the schedule grammar of shared/schedule.js (parseSchedule); there is no other metadata. The function sees `zod` (the
// capabilities, as in routine_run) and receives the run's `input`. Pure: no files, no registry.
import { parseSchedule } from './schedule.js'

const MAX_SOURCE_CHARS = 20_000
export const ROUTINE_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/

// "when — what": an em dash (or an en dash, or a spaced hyphen) between the two
const HEAD = /^(?:\/\/|#)\s*(.+?)\s+(?:[—–]|-{1,2})\s+(\S.*?)\s*$/

/** The first line of a routine file -> { when, what, schedule } or { error }. `schedule` is the cron shape schedule.js computes with. */
export function parseHeader(source) {
  const lines = String(source ?? '')
    .replace(/^﻿/, '')
    .split('\n')
  // a program may start with a #! line: the header is the line after it
  const first = (lines[0].startsWith('#!') ? lines[1] || '' : lines[0]).trim()
  if (!first.startsWith('//') && !first.startsWith('#'))
    return {
      error:
        'the first line must be a comment: // <when> — <what it does> (or # for Python and shell), like // weekdays 09:00 — save late orders',
    }
  const m = HEAD.exec(first)
  if (!m) return { error: 'the first line must read // <when> — <what it does> (an em dash between the two)' }
  const schedule = parseSchedule(m[1])
  if (!schedule)
    return {
      error: `"${m[1]}" is not a schedule (try: weekdays 09:00, daily 08:00, mon,wed 18:30, every 15 min, monthly on the 1st at 08:00, first monday of the month at 08:00, once 2026-12-01 09:00, by hand)`,
    }
  return { when: m[1], what: m[2], schedule }
}

/** The body the sandbox runs for a routine's source: the function, called with the run's input (`zod` is already in scope). */
export const routineBody = (source) =>
  `return (${String(source ?? '')
    .trim()
    .replace(/^\s*;+/gm, '')
    .replace(/;+$/, '')}\n)(input)`

/** What is wrong with a routine file (its header or its code), or '' when it can be kept. Parsed, not run. */
/** Languages a routine can be written in, by file extension: JavaScript runs in Zod's sandbox, the others as ordinary programs. */
export const ROUTINE_EXT = ['js', 'py', 'sh', 'ts']

export function routineProblem(source, ext = 'js') {
  if (typeof source !== 'string' || !source.trim()) return 'the routine is empty'
  if (source.length > MAX_SOURCE_CHARS)
    return `the routine is ${source.length} characters; keep it under ${MAX_SOURCE_CHARS}`
  const head = parseHeader(source)
  if (head.error) return head.error
  if (ext !== 'js') return '' // a program in another language is the host's to run; it is only checked when it runs
  try {
    // Parse, do not merely compile: under Bun `new vm.Script` accepts text that is not JavaScript. The source is scanned AS THE SANDBOX
    // WRAPS IT, so what is kept is exactly what will run.
    new Bun.Transpiler({ loader: 'js' }).scan(`(async function (zod, input) { 'use strict'\n${routineBody(source)}\n})`)
    return ''
  } catch (e) {
    return `the routine does not compile: ${String(e?.message || e).slice(0, 160)}`
  }
}
