// ── A routine's track record: what the decision model sees of the routines it keeps, and what it hands the writer to improve one ─────────────
// The record is the run history every routine already has (routines.runs): no second store. A routine that worked keeps being offered with its
// count; one that failed on its last runs says so, so the decision model can run it, ask the writer to revise it (generate, role author) or
// leave it. Nothing here decides: it only states what happened and gives the writer what it needs to rewrite from.
const clip = (s, n) => {
  s = String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

/** From a routine's runs (newest first, as routines.runs gives them): how many worked, how many failed, how many failures in a row now. */
export function trackOf(runs = []) {
  const list = runs.filter((r) => r && (r.status === 'ok' || r.status === 'error'))
  const ok = list.filter((r) => r.status === 'ok').length
  const failed = list.length - ok
  const streak = list.findIndex((r) => r.status === 'ok')
  const failing = streak === -1 ? list.length : streak // newest first: the failures before the first success
  const lastError = list.find((r) => r.status === 'error')?.error || ''
  return { runs: list.length, ok, failed, failing, lastError }
}

/** The routine as the decision model reads it: its id alone when it has never run, else the id with how it has gone. */
export function labelOf(id, runs) {
  const t = trackOf(runs)
  if (!t.runs) return id
  const counts = `${t.ok} ok${t.failed ? `, ${t.failed} failed` : ''}`
  if (t.failing >= 2)
    return `${id} (${counts}; failed its last ${t.failing} runs: ${clip(t.lastError, 80)}; revise or replace it)`
  if (t.failing === 1) return `${id} (${counts}; its last run failed: ${clip(t.lastError, 80)})`
  return `${id} (${counts})`
}

/**
 * The brief for the writer when it is asked to author or revise a routine: for each routine the brief names that has been failing, its
 * program and its last errors are added, so the writer rewrites what is there instead of starting blind. Other briefs come back unchanged.
 * @param {string} brief
 * @param {{ ids: string[], runs: (id: string) => object[], source: (id: string) => string }} env
 */
export function reviseContext(brief, { ids, runs, source }) {
  const text = String(brief || '')
  const extra = []
  for (const id of ids) {
    if (!new RegExp(`(^|[^a-z0-9_-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9_-])`, 'i').test(text))
      continue
    const rs = runs(id) || []
    const t = trackOf(rs)
    if (!t.failing) continue
    const errors = rs
      .filter((r) => r.status === 'error')
      .slice(0, 3)
      .map((r) => `- ${clip(r.error, 300)}`)
      .join('\n')
    extra.push(
      `Routine ${id} failed its last ${t.failing} run${t.failing === 1 ? '' : 's'}. Its program:\n${String(source(id) || '').slice(0, 6000)}\nRecent errors:\n${errors}\nWrite the whole corrected program, not a patch.`,
    )
  }
  return extra.length ? `${text}\n\n${extra.join('\n\n')}` : text
}
