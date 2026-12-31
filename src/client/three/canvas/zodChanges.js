// Zod's own edits to itself (a setting, a chat's name or folder, a skill, a note, a connector ...) as a BEFORE -> AFTER change in the same language as a file diff:
// "-" the old value in red, "+" the new one in green. The old value is taken from what the tool answered (zod_settings says "it was ..."); where it is not known only the
// new one is shown. Pure (no drawing), so it can be tested.

const clip = (v, n = 160) => {
  const s = String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}
const lines = (t) =>
  String(t ?? '')
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l, i, all) => l || i < all.length - 1)
const base = (u) =>
  String(u || '')
    .split(/[?#]/)[0]
    .split('/')
    .filter(Boolean)
    .pop() || String(u || '')
const to = (sign, list) => list.map((s) => ({ sign, s }))
const one = (sign, s) => to(sign, [clip(s)])

/** The old value a tool's answer gives: "appearance is now dark (it was light: to undo ...)" / "x is back to its default (a); it was b". */
export function beforeOf(name, a, result) {
  const t = String(result ?? '')
  if (name === 'zod_settings' && a.op === 'reset')
    return {
      before: /; it was (.*)$/s.exec(t)?.[1]?.trim() ?? null,
      after: /default \((.*?)\);/s.exec(t)?.[1] ?? 'its default',
    }
  if (name === 'zod_settings')
    return { before: /\(it was (.*?)(?::| to undo|\))/s.exec(t)?.[1]?.trim() ?? null, after: String(a.value ?? '') }
  return { before: null, after: null }
}

const steps = (v) => (Array.isArray(v) ? v : String(v || '').split(/\n|;/)).map((x) => clip(x, 90)).filter(Boolean)

/** Per tool: what changed, as [title, rows] for the call's arguments `a` and answer `t`; undefined when this call changes nothing. */
const HANDLERS = {
  zod_settings: (a, t) => {
    if (a.op !== 'set' && a.op !== 'reset') return undefined
    const { before, after } = beforeOf('zod_settings', a, t)
    return [String(a.key || 'setting'), [...(before != null ? one('-', before) : []), ...one('+', after)]]
  },
  chat_manage: (a) => {
    const by = {
      rename: () => ['chat title', one('+', a.title)],
      move: () => ['folder', one('+', a.folder || 'no folder')],
      new: () => [
        'new chat',
        [...(a.folder ? one('+', `in ${a.folder}`) : []), ...(a.task ? one('+', `“${clip(a.task, 100)}”`) : [])],
      ],
      delete: () => ['chat', one('-', a.id || 'this chat')],
    }
    return by[a.op]?.()
  },
  theme_make: (a) => ['theme', one('+', a.phrase)],
  wallpaper_manage: (a) => (a.op === 'set' ? ['wallpaper', one('+', base(a.url))] : undefined),
  library_manage: (a) => {
    if (a.op !== 'save' && a.op !== 'remove') return undefined
    const title = `${a.kind === 'agent' ? 'agent' : 'skill'} ${a.name || ''}`.trim()
    return [
      title,
      a.op === 'remove'
        ? one('-', a.name)
        : [...(a.description ? one('+', a.description) : []), ...to('+', lines(a.body))],
    ]
  },
  memory_remember: (a) => [`note ${a.name || ''}`.trim(), to('+', lines(a.note))],
  memory_forget: (a) => ['note', one('-', a.name)],
  connectors_manage: (a) => {
    if (a.op !== 'connect' && a.op !== 'disconnect') return undefined
    const on = a.op === 'connect'
    return [
      String(a.id || a.name || 'connector'),
      [...one('-', on ? 'not connected' : 'connected'), ...one('+', on ? 'connected' : 'disconnected')],
    ]
  },
  notifications_manage: (a, t) => {
    if (a.op !== 'clear') return undefined
    const n = /cleared (\d+)/i.exec(t)?.[1]
    return ['notifications', [...(n ? one('-', `${n} notifications`) : []), ...one('+', 'none')]]
  },
  update_manage: (a) => (a.op === 'apply' ? ['Zod', one('+', 'installing the newer version')] : undefined),
  plan_update: (a) => [
    'plan',
    a.op === 'set' ? to('+', steps(a.steps)) : one('+', `step ${a.step ?? ''} ${a.op}`.trim()),
  ],
  routine_save: (a) => [
    `routine ${a.id || ''}`.trim(),
    [...(a.when ? one('+', `when: ${a.when}`) : []), ...(a.what ? one('+', a.what) : [])],
  ],
  routine_remove: (a) => [`routine ${a.id || ''}`.trim(), one('-', a.id)],
  routine_toggle: (a) => [`routine ${a.id || ''}`.trim(), one('+', 'switched on or off')],
  relay_save: (a) => [
    `relay ${a.id || ''}`.trim(),
    [...(a.when ? one('+', `when: ${a.when}`) : []), ...(a.what ? one('+', a.what) : [])],
  ],
  relay_remove: (a) => [`relay ${a.id || ''}`.trim(), one('-', a.id)],
  relay_toggle: (a) => [`relay ${a.id || ''}`.trim(), one('+', 'switched on or off')],
}

/**
 * The change a call of Zod's own made, or null when it is not one that edits Zod.
 * @param {string} name the tool
 * @param {any} a its arguments
 * @param {any} result the text it answered
 * @returns {null | { title: string, rows: { sign: string, s: string }[], add: number, del: number }}
 */
export function zodChange(name, a = {}, result = '') {
  const got = Object.hasOwn(HANDLERS, name) ? HANDLERS[name](a, String(result ?? '')) : undefined
  if (!got?.[1]?.length) return null
  const [title, rows] = got
  return { title, rows, add: rows.filter((r) => r.sign === '+').length, del: rows.filter((r) => r.sign === '-').length }
}
