// What the model is told about the screens Zod shows in the chat (Updates, Settings, Notifications, Routines, ...). Those messages live only in the page: the
// hub's history has just what was typed and written by a model, so without this the model does not know a card is open or what the person pressed, and asks
// "which project?". Each send carries a short digest, kept out of the saved chat, so the model can answer about the card and act on it with its own tools.

import { contextParts, updateView } from '../zodLive.js'
import { conv, msgsOf, st } from './appState.js'
import { actSteps } from './chatSay.js'
import { folderLabel } from './composerPicks.js'
import { CX } from './mainLayout.js'
import { setSchema } from './settingsSchema.js'
import { G, V } from './shared.js'
import { SHORTCUTS } from './shortcuts.js'
import { UPD } from './sidebarRows.js'

const LAST = 8 // the most recent page-only messages of this chat that are described
const CLIP = 420
const TOTAL = 2800 // the hub keeps 3000 characters of the digest (chat.js)

/** card -> what it shows, and what the model can do about it (only tools that exist: the person presses the card's own buttons for the rest). */
const CARDS = {
  'zod-update': [
    'Updates: the version running and whether a newer one is out',
    'update_manage (status, check, and apply: the person is asked first)',
  ],
  'zod-notifications': [
    'Notifications: what finished, failed or waits for Allow / Deny',
    "notifications_manage (list, read, readAll, dismiss, clear); Allow and Deny are the person's to press",
  ],
  'zod-routines': [
    'Routines: the jobs Zod runs on its own',
    'routine_list, routine_run, routine_toggle, routine_save, routine_remove',
  ],
  'zod-connectors': [
    'Connectors: the apps Zod is linked to',
    'zod_status lists them; connector tools are named name__tool',
  ],
  'zod-folder': ['Folder picker: where Zod may read and write', 'zod_settings key workFolder'],
  'zod-model': [
    "Model picker: the provider's models, free first",
    'models_list to search them; zod_settings to choose one',
  ],
  'zod-wallpapers': [
    'Wallpapers: pictures to pick from',
    'wallpaper_manage (list, set); zod_settings for show or hide',
  ],
  'zod-shortcuts': ['Keyboard shortcuts', 'read-only for you; the person says the keys and what they do'],
  'zod-usage': [
    'Usage: messages per day',
    'answer from the numbers it shows; chats_search and chat_manage for what was said',
  ],
  'zod-search': ['Chat list and search', 'chats_search, chat_manage'],
  'zod-context': ["Context: how full the model's memory is", 'chat_manage op compact'],
  'zod-session': ['Folder, model and mode in use', 'zod_settings (workFolder, mode, models)'],
  'zod-settings': [
    'Settings group (look, sound, models, agent...)',
    'zod_settings op get / set / reset (set confirms what it was); theme_make for a colour',
  ],
  'zod-daemon': [
    'Computer and Chrome: the daemon on this computer and the Chrome extension, and what to do next',
    'zod_status (daemon, extension); the person presses the buttons and types the pairing code',
  ],
  'zod-themes': ['Colour themes', 'theme_make from words such as "sea green"'],
  'zod-tiles': ['Settings overview: one tile per group', 'zod_settings'],
  'zod-home': ['Home: a tile for each screen', 'zod_open to show a page'],
  'zod-menu': ['A menu of choices', 'the person presses a choice'],
  'zod-ui': ['A form or data view you made', 'the answers come back as the next message'],
}

const list = (a, f, n = 10) => {
  const x = (a || []).slice(0, n).map(f)
  return x.length ? x.join('; ') + ((a || []).length > n ? `; and ${(a || []).length - n} more` : '') : 'none'
}

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayName = (k) => {
  const d = new Date(Math.floor(k / 10000), Math.floor((k % 10000) / 100) - 1, k % 100)
  return `${WEEKDAY[d.getDay()]} ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** The Usage card's numbers: totals, the busiest days, each weekday and the chats that took most. */
function usageData() {
  const g = G.usageGather?.() // chatUsage.js sets it: importing that file here would load it before the app's view table exists
  if (!g) return ''
  const { chats, perDay, perWeekday, perChat, all, sent } = g
  const days = [...perDay.entries()].sort((a, b) => b[1].n - a[1].n)
  const top = [...chats].sort((a, b) => (perChat.get(b.id) || 0) - (perChat.get(a.id) || 0))
  return `${all} messages (${sent} written by the person) on ${perDay.size} days in ${chats.length} chats. Busiest days: ${list(days, ([k, d]) => `${dayName(k)} = ${d.n}`, 5)}. By weekday: ${WEEKDAY.map((n, i) => `${n} ${perWeekday[i]}`).join(', ')}. Most active chats: ${list(top, (c) => `${c.title} (${perChat.get(c.id) || 0})`, 5)}`
}

/** How full the model's memory is in this chat, and what takes the room. */
function contextData() {
  const b = contextParts(
    msgsOf(st.sel).filter((m) => !m.local),
    (CX.servers || []).filter((v) => v.status === 'connected'),
    CX.win,
    conv(st.sel)?.ctx || 0,
  )
  return `${b.pct}% of the model's memory is used (${b.used} of ${b.win} tokens). What takes it: ${list(b.rows, (r) => `${r.name} ${r.tokens}`, 8)}`
}

/** What a card actually lists, in words: the model cannot see the drawing, so a question about a card is answered from this. */
const DATA = {
  'zod-daemon': () => G.daemonSummary?.() || '',
  'zod-shortcuts': () =>
    `built in: ${list(SHORTCUTS, ([k, w]) => `${w} = ${k}`, 40)}. Of their own: ${list(st.shortcuts, (x) => `${x.label} = ${x.keys}`)}`,
  'zod-home': () =>
    `Settings, Wallpaper, Notifications (${(st.notes || []).length}), Routines (${(st.routines || []).length}), Connectors (${(CX.servers || []).length}), Keyboard shortcuts, Context, Usage, Updates, Computer and Chrome, Search`,
  'zod-themes': () =>
    `appearance ${st.settings?.appearance || 'auto'}, colour theme ${st.settings?.colorTheme || 'default'}`,
  'zod-notifications': () =>
    `${(st.notes || []).length} in all, ${(st.notes || []).filter((n) => n.unread).length} unread. Newest: ${list(st.notes, (n) => `${n.unread ? '(unread) ' : ''}${String(n.title).slice(0, 80)}`, 8)}`,
  'zod-routines': () =>
    list(
      st.routines,
      (r) => `${r.name || r.title || r.id} (${r.on ? 'on' : 'off'}${r.status === 'error' ? ', failing' : ''})`,
    ),
  'zod-connectors': () => list(CX.servers, (c) => `${c.name || c.id} (${c.status})`),
  'zod-usage': usageData,
  'zod-context': contextData,
  'zod-search': () =>
    `chats, newest first: ${list(
      V.convs.filter((c) => !c.fresh && !c.panelKind),
      (c) => c.title,
      12,
    )}`,
  'zod-session': () => `folder ${folderLabel()}, model ${st.model}, mode ${st.mode}`,
  'zod-model': () => `model now ${st.model}`,
  'zod-folder': () => `folder now ${folderLabel()}`,
  'zod-wallpapers': () => `wallpaper ${st.settings?.wallOn === false ? 'hidden' : 'showing'}`,
}

/** The values a group of settings shows (a toggle, a choice, a typed value), as "name = value". Keys and other secrets are never included. */
function settingRows(id) {
  const g = setSchema().find((x) => x.id === id)
  const value = (r) =>
    r.t === 'toggle'
      ? r.get()
        ? 'on'
        : 'off'
      : r.t === 'input'
        ? String(st.settings?.[r.key] ?? '').slice(0, 80) || 'empty'
        : r.get()
  return list(
    (g?.rows || []).filter(
      (r) => ['toggle', 'seg', 'select', 'input', 'info'].includes(r.t) && !r.secret && (!r.show || r.show()),
    ),
    (r) => `${r.l} = ${value(r)}`,
    40,
  )
}

/** The labels of a menu card, by group. */
function menuRows(body) {
  const items = G.menuItems?.(JSON.parse(body).id) || []
  return list(items, (i) => (i.hd ? `[${i.hd}]` : `${i.label}${i.on ? ' (on)' : ''}`), 30)
}

/** What the card holds, or '' when the card has no list (its description says it all). */
function contents(lang, sec, body = '{}') {
  try {
    if (lang === 'zod-settings') return settingRows(sec)
    if (lang === 'zod-tiles')
      return list(
        setSchema().filter((g) => g.rows?.length),
        (g) => g.title,
        12,
      )
    if (lang === 'zod-menu') return menuRows(body)
    if (lang === 'zod-ui') return body.slice(0, 500)
    return DATA[lang]?.() || ''
  } catch (_e) {
    return ''
  }
}

const FENCE = /```(zod-[a-z]+)\n([\s\S]*?)\n```/g

/** The facts that change under the cards, in one line each. */
function facts() {
  const un = (st.notes || []).filter((n) => n.unread).length
  const rt = st.routines || []
  const v = updateView(UPD.s)
  return [
    `chat "${conv(st.sel)?.title || 'New chat'}" in folder ${folderLabel()}`,
    `mode ${st.mode}, model ${st.model}`,
    `update: ${v.label}${v.sub ? ` (${v.sub})` : ''}`,
    `${un} unread notification${un === 1 ? '' : 's'}`,
    `${rt.filter((r) => r.on).length} of ${rt.length} routines on`,
  ].join('; ')
}

/** One page-only message as a line for the model. */
function line(m, seen) {
  if (m.r === 'u') return `Person: ${String(m.t).slice(0, 200)}`
  const cards = []
  const said = String(m.t || '').replace(FENCE, (_s, lang, body) => {
    if (lang === 'zod-steps') return ''
    const c = CARDS[lang]
    let sec = ''
    try {
      sec = JSON.parse(body).section || ''
    } catch (_e) {}
    const key = `${lang}:${sec}`
    const has = seen.has(key) ? '' : contents(lang, sec, body) // the newest copy of a card carries its contents, older ones only say they were shown
    seen.add(key)
    if (c) cards.push(`[card: ${c[0]}${sec ? ` (${sec})` : ''}${has ? `. It shows: ${has}` : ''}. You can: ${c[1]}]`)
    return ''
  })
  const did = m.act ? (actSteps(m.act) || []).join('; ') : ''
  const words = said.replace(/\s+/g, ' ').trim().slice(0, CLIP)
  return `Zod showed: ${[words, ...cards, did && `reported: ${did}`].filter(Boolean).join(' ')}`
}

/** The digest for this chat: the screens and notices the person can see right now, newest last, and how things stand. '' when there are none. */
export function uiNotes(id) {
  const shown = msgsOf(id)
    .filter((m) => m.local)
    .slice(-LAST)
  if (!shown.length) return ''
  const seen = new Set(),
    now = `Now: ${facts()}.`
  let room = TOTAL - now.length
  const lines = []
  for (const m of shown.reverse()) {
    // newest first, so a long old card is what gets dropped when the digest is full
    const l = line(m, seen)
    if (l.length > room && lines.length) break
    room -= l.length + 1
    lines.push(l.slice(0, Math.max(room + l.length, 400)))
  }
  return `${lines.reverse().join('\n')}\n${now}`
}

G.uiNotes = uiNotes
