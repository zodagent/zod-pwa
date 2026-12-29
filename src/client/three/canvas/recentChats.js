// The "Recent" list in the sidebar: the latest chats, each with the folder it works in, and an × that takes it off this list (the chat itself stays where it is).
// Pure, so it can be tested; the sidebar draws it (sidebarRecent.js).

export const RECENT_CAP = 5

/**
 * @param {{ id: string, ts?: number, pin?: boolean, parent?: string, fresh?: boolean, title?: string }[]} convs
 * @param {{ hidden?: Set<string>, folderOf?: (c: any) => string, cap?: number, now?: number }} o
 * @returns {{ c: any, folder: string }[]}
 */
export function pickRecent(
  convs,
  { hidden = new Set(), folderOf = () => '', cap = RECENT_CAP, now = Date.now() } = {},
) {
  const at = (c) => Number(c.ts) || now // a new chat nothing was sent to yet has no time: it is the newest
  return convs
    .filter((c) => (c.ts || c.fresh) && !c.parent && !c.pin && !hidden.has(c.id)) // every chat is recent, new ones and ones answering now too (they are also under Active and in their folder); a sub-chat and a pinned one (it has its own place) are not
    .sort((a, b) => at(b) - at(a))
    .slice(0, cap)
    .map((c) => ({ c, folder: folderOf(c) }))
}

/**
 * The chat an arrow in the header opens: the neighbour of `sel` in the Recent list (ids, newest first). Back is the next older chat, forward the next newer one;
 * null when there is none (the arrow is dim). From a chat that is not in the list (a pinned or an empty new one), back goes to the newest recent chat.
 * @param {string[]} ids
 * @param {string} sel
 * @param {'back' | 'fwd'} dir
 * @returns {string | null}
 */
export function recentStep(ids, sel, dir) {
  const i = ids.indexOf(sel)
  if (dir === 'back') return (i < 0 ? ids[0] : ids[i + 1]) ?? null
  return i > 0 ? ids[i - 1] : null
}

const KEY = 'zod.recentHidden'

/** The chats the person took off the list, kept in this browser (a convenience, so it may come back empty). */
export function loadHidden() {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) || '[]'))
  } catch {
    return new Set()
  }
}
export function saveHidden(set) {
  try {
    localStorage.setItem(KEY, JSON.stringify([...set].slice(-200)))
  } catch {
    /* private window or blocked storage: the list simply forgets */
  }
}
