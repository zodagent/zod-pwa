// A command's result in terminal terms: the exit code as a word and the output as lines. Pure.

const num = (...vs) => vs.find((v) => typeof v === 'number' && Number.isFinite(v))

/**
 * @param {any} raw the result text
 * @param {any} parsed the result as an object when it was JSON
 * @param {boolean} bad the call failed
 * @returns {{ exit: number | null, word: string, failed: boolean, out: string }}
 */
export function commandResult(raw, parsed, bad = false) {
  let out = ''
  let exit = null
  if (parsed && typeof parsed === 'object') {
    out = [parsed.output, parsed.stdout, parsed.stderr, parsed.error]
      .filter((s) => typeof s === 'string' && s)
      .join('\n')
    exit = num(parsed.exitCode, parsed.exit_code, parsed.code, parsed.exit) ?? null
  } else out = String(raw ?? '')
  if (/^\(done\)$/.test(out.trim())) out = ''
  const failed = bad || (exit != null && exit !== 0)
  return { exit, word: exit != null ? `exit ${exit}` : failed ? 'failed' : '', failed, out: out.replace(/\s+$/, '') }
}

/** The lines to show: the first `max` (or all), and how many are held back. */
export function capLines(all, max, showAll) {
  if (showAll || all.length <= max) return { shown: all, hidden: 0 }
  return { shown: all.slice(0, max), hidden: all.length - max }
}
