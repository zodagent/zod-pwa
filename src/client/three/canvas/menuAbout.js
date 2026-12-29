// A menu answered in the chat says what it is a menu OF: "the chat “hello”, in the folder “Downloads” (/home/rana/Downloads)". Pure, so it can be tested.

const q = (s, n = 40) => {
  const t = String(s || '')
    .replace(/\s+/g, ' ')
    .trim()
  return `“${t.length > n ? `${t.slice(0, n - 1)}…` : t}”`
}

/** The words for a chat and the folder it works in. `folder` is { name, path } or null. */
export function aboutChat(title, folder) {
  const where = folder?.name
    ? `in the folder ${q(folder.name)}${folder.path && folder.path !== folder.name ? ` (${folder.path})` : ''}`
    : folder?.path
      ? `working in ${folder.path}`
      : 'in no folder'
  return { name: `the chat ${q(title || 'New chat')}`, where, short: q(title || 'New chat', 28) }
}

/** The words for a folder itself. */
export function aboutFolder(name, path) {
  return {
    name: `the folder ${q(name)}`,
    where: path && path !== name ? `at ${path}` : '',
    short: q(name, 28),
  }
}

/** The line a menu opens with: what it is for, then what to do. */
export function menuIntro(about) {
  if (!about) return 'Here is what you can do here. Press one and I will do it and tell you when it is done.'
  return `Here is what you can do with **${about.name}**${about.where ? `, ${about.where}` : ''}. Press one and I will do it and tell you when it is done.`
}
