// The notifications card, grouped: the same notification again and again next to each other is ONE row with a count ("Zod is up to date ×3"), like the tool rows.
// A question waiting for the person's answer and a problem are never merged: each must be seen. Pure, so it can be tested.

/** What may be merged: not a question that waits for Allow / Deny, not a problem or a warning. */
const mergeable = (n) => !n.approval && n.kind !== 'approval' && n.level !== 'bad' && n.level !== 'warn'

const same = (a, b) =>
  mergeable(a) && mergeable(b) && a.kind === b.kind && a.title === b.title && (a.sub || '') === (b.sub || '')

/**
 * Rows of the list, newest first (the order given): { n: the newest of the row, members, count: how many notifications it stands for (a stored count counts too), unread: any of them }.
 * Only neighbours merge: a different notification between two equal ones keeps them apart, so the list still reads in time order.
 * @param {any[]} notes
 */
export function groupNotes(notes) {
  const out = []
  for (const n of notes) {
    const last = out.at(-1)
    if (last && same(last.n, n)) {
      last.members.push(n)
      last.count += n.count || 1
      last.unread ||= !!n.unread
    } else out.push({ n, members: [n], count: n.count || 1, unread: !!n.unread })
  }
  return out
}

/** The chip at the right of a row's title: "×3", or nothing for a single one. */
export const chipOf = (g) => (g.count > 1 ? `×${g.count}` : '')
