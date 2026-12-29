// What the model is told about the screens Zod shows in the chat (Updates, Settings, Notifications, Routines, ...). Those messages live only in the page: the
// hub's history has just what was typed and written by a model, so without this the model does not know a card is open or what the person pressed, and asks
// "which project?". Each send carries a short digest, kept out of the saved chat, so the model can answer about the card and act on it with its own tools.

import { updateView } from '../zodLive.js'
import { msgsOf, st } from './appState.js'
import { actSteps } from './chatSay.js'
import { G } from './shared.js'
import { UPD } from './sidebarRows.js'

const LAST = 8 // the most recent page-only messages of this chat that are described
const CLIP = 420

/** card -> what it shows, and what the model can do about it (only tools that exist: the person presses the card's own buttons for the rest). */
const CARDS = {
  'zod-update': [
    'Updates: the version running and whether a newer one is out',
    'the person presses Install; read how Zod stands with zod_status',
  ],
  'zod-notifications': [
    'Notifications: what finished, failed or waits for Allow / Deny',
    'the person presses Allow or Deny; zod_status says what is running',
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
  'zod-usage': ['Usage: messages per day', 'chats_search and chat_manage list the chats'],
  'zod-search': ['Chat list and search', 'chats_search, chat_manage'],
  'zod-context': ["Context: how full the model's memory is", 'chat_manage op compact'],
  'zod-session': ['Folder, model and mode in use', 'zod_settings (workFolder, mode, models)'],
  'zod-settings': [
    'Settings group (look, sound, models, agent...)',
    'zod_settings op get / set / reset (set confirms what it was); theme_make for a colour',
  ],
  'zod-themes': ['Colour themes', 'theme_make from words such as "sea green"'],
  'zod-tiles': ['Settings overview: one tile per group', 'zod_settings'],
  'zod-home': ['Home: a tile for each screen', 'zod_open to show a page'],
  'zod-menu': ['A menu of choices', 'the person presses a choice'],
  'zod-ui': ['A form or data view you made', 'the answers come back as the next message'],
}

const FENCE = /```(zod-[a-z]+)\n([\s\S]*?)\n```/g

/** The facts that change under the cards, in one line each. */
function facts() {
  const un = (st.notes || []).filter((n) => !n.read).length
  const rt = st.routines || []
  const v = updateView(UPD.s)
  return [
    `mode ${st.mode}, model ${st.model}`,
    `update: ${v.label}${v.sub ? ` (${v.sub})` : ''}`,
    `${un} unread notification${un === 1 ? '' : 's'}`,
    `${rt.filter((r) => r.on).length} of ${rt.length} routines on`,
  ].join('; ')
}

/** One page-only message as a line for the model. */
function line(m) {
  if (m.r === 'u') return `Person: ${String(m.t).slice(0, 200)}`
  const cards = []
  const said = String(m.t || '').replace(FENCE, (_s, lang, body) => {
    if (lang === 'zod-steps') return ''
    const c = CARDS[lang]
    let sec = ''
    try {
      sec = JSON.parse(body).section || ''
    } catch (_e) {}
    if (c) cards.push(`[card: ${c[0]}${sec ? ` (${sec})` : ''}. You can: ${c[1]}]`)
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
  return `${shown.map(line).join('\n')}\nNow: ${facts()}.`
}

G.uiNotes = uiNotes
