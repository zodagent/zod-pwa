// The notifications card, grouped, like the tool rows with their ×N:
//  - the replies and results of ONE chat (in one folder) are ONE row, even when other notifications came between them ("tell me my location ×8"), that opens to its members;
//  - the same system notification again and again next to each other is one row ("Zod is up to date ×3").
// A question waiting for the person's answer and a problem are never merged: each must be seen. Pure, so it can be tested.

/** What may be merged: not a question that waits for Allow / Deny, not a problem or a warning. */
const mergeable = (n) => !n.approval && n.kind !== 'approval' && n.level !== 'bad' && n.level !== 'warn'

const same = (a, b) =>
  mergeable(a) && mergeable(b) && a.kind === b.kind && a.title === b.title && (a.sub || '') === (b.sub || '')

const row = (key, by, n) => ({
  key,
  by,
  n,
  members: [n],
  count: n.count || 1,
  unread: !!n.unread,
  title: n.title,
  folder: '',
})
const add = (g, n) => {
  g.members.push(n)
  g.count += n.count || 1
  g.unread ||= !!n.unread
}

/**
 * Rows of the list, newest first (the order given). A row: { key (steady, for remembering that it is open), by: 'one' | 'same' | 'chat', n: the newest member, members (newest
 * first), count: how many notifications it stands for (a stored count counts too), unread: any member, title, folder }. A chat's row is titled with the chat (`titleOf`)
 * and carries its folder's name (`folderOf`); a row of one member is just that notification.
 * @param {any[]} notes
 * @param {{ folderOf?: (session: string) => string, titleOf?: (session: string) => string }} [o]
 */
export function groupNotes(notes, { folderOf = () => '', titleOf = () => '' } = {}) {
  const out = [],
    chats = new Map()
  for (const n of notes) {
    if (!mergeable(n)) {
      out.push(row(`one:${n.id}`, 'one', n))
      continue
    }
    if (n.session) {
      const key = `chat:${n.session}|${folderOf(n.session)}`,
        g = chats.get(key)
      if (g) add(g, n)
      else {
        const r = row(key, 'chat', n)
        chats.set(key, r)
        out.push(r)
      }
      continue
    }
    const last = out.at(-1)
    if (last && last.by !== 'chat' && last.by !== 'one' && same(last.n, n)) add(last, n)
    else out.push(row(`same:${n.kind}|${n.title}|${n.sub || ''}`, 'same', n))
  }
  for (const g of out)
    if (g.by === 'chat' && g.members.length > 1) {
      g.title = titleOf(g.n.session) || g.n.title
      g.folder = folderOf(g.n.session)
    }
  return out
}

/** The chip at the right of a row's title: "×3", or nothing for a single one. */
export const chipOf = (g) => (g.count > 1 ? `×${g.count}` : '')

/** A row that stands for more than one notification opens (and shuts) to show them. */
export const opens = (g) => g.members.length > 1
