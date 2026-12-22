// ── Cutting a line of monospace text by how wide it is drawn, not by how many characters it has ──────────────────────────────────────────
// Chinese, Japanese, Korean and emoji take two columns of a monospace line: cutting by character count let such a line run past the panel
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}]/u
const columns = (ch) => (WIDE.test(ch) ? 2 : 1)
/** A line cut into pieces of at most `per` columns. */
export function cutColumns(line, per) {
  const out = []
  let cur = ''
  let used = 0
  for (const ch of line) {
    const c = columns(ch)
    if (used + c > per) {
      out.push(cur)
      cur = ''
      used = 0
    }
    cur += ch
    used += c
  }
  out.push(cur)
  return out
}
