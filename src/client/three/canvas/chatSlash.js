// Slash commands in the chat: each place, the model, the folder, the mode, the theme and Compact are answered here, as steps Zod reports, the same
// as pressing the control. The first word picks the command; the rest is its argument (for example /theme light, /mode auto, /search invoice).

import { msgsOf, projAdd, st } from './appState.js'
import { compactNow } from './autoCompact.js'
import { liveMode, toggleTheme } from './chatActions.js'
import { note } from './chatSay.js'
import { useNoFolder } from './folderInline.js'
import { modelChoices } from './modelList.js'
import { G, V } from './shared.js'

/* ---------- slash commands: every one is answered in the chat, with the same steps as pressing the control ---------- */
const SLASH_PLACES = {
  '/settings': 'settings',
  '/wallpaper': 'wallpaper',
  '/shortcuts': 'shortcuts',
  '/notifications': 'notifications',
  '/relays': 'relays',
  '/relay': 'relays',
  '/apps': 'connectors',
  '/routines': 'routines',
  '/routine': 'routines',
  '/connectors': 'connectors',
  '/connect': 'connectors',
  '/usage': 'usage',
  '/context': 'context',
  '/update': 'update',
  '/updates': 'update',
  '/folder': 'folder',
  '/menu': 'home',
  '/help': 'home',
  '/setup': 'settings',
}

/** Answers a slash command. Returns true when it did (the message is not sent on to the model). */
G.slash = (cmd, arg, said) => {
  cmd = cmd.toLowerCase()
  const open = (kind, only) => {
    G.chatPanel(kind, only, said)
    return true
  }
  if (cmd === '/ui' || cmd === '/form') {
    if (!arg) return open('home')
    G.uiAsk(arg, said)
    return true
  }
  if (cmd === '/search') {
    st.searchQ = arg
    return open('search')
  }
  if (cmd === '/model') {
    const hit = arg ? modelChoices().find((m) => String(m).toLowerCase().includes(arg.toLowerCase())) : null
    if (hit) {
      st.settings.llmModel = hit
      st.model = hit
      V.persist()
      msgsOf(st.sel).push({ r: 'u', t: said, ts: Date.now(), local: true })
      note('success', `I will think with ${String(hit).replace(/^~/, '')}.`)
      return true
    }
    return open('settings') // the model is changed in Settings
  }
  if (cmd === '/folder' && arg) {
    msgsOf(st.sel).push({ r: 'u', t: said, ts: Date.now(), local: true })
    if (/^(none|no folder|off)$/i.test(arg)) {
      useNoFolder()
      return true
    }
    projAdd(arg)
    note('success', `I will work in ${arg}.`)
    return true
  }
  if (SLASH_PLACES[cmd]) return open(SLASH_PLACES[cmd])
  if (cmd === '/theme') {
    const to = /^(dark|light|auto)$/i.test(arg) ? arg.toLowerCase() : st.settings.theme === 'dark' ? 'light' : 'dark'
    msgsOf(st.sel).push({ r: 'u', t: said, ts: Date.now(), local: true })
    toggleTheme(to)
    note('success', `Appearance is now ${to}. Saved.`)
    return true
  }
  if (cmd === '/mode') {
    const m = /^auto/i.test(arg) ? 'Auto' : /^(ask|plan)/i.test(arg) ? 'Ask' : st.mode === 'Ask' ? 'Auto' : 'Ask'
    msgsOf(st.sel).push({ r: 'u', t: said, ts: Date.now(), local: true })
    liveMode(m)
    note('success', m === 'Ask' ? 'I will ask before I change anything.' : 'I will go ahead without asking.')
    return true
  }
  if (cmd === '/compact') {
    msgsOf(st.sel).push({ r: 'u', t: said, ts: Date.now(), local: true })
    note('info', 'Compacting this chat…')
    compactNow()
    return true
  }
  return false
}
