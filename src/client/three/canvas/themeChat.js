// "Ask Zod to make one": opens a chat that asks Zod to design a color theme and answer with a palette block the app applies (themes.js themeFromChat).

import { startChat } from './chatActions.js'
import { send } from './sendAndReply.js'

export function askThemeChat() {
  startChat()
  send(
    'Design a color theme for Zod. First ask me one short question about the feel I want (colors, mood, dark or light). Then reply with a one-line description and ONE fenced block exactly like this, with real hex colors (b1 page, b2 panel, b3 deeper panel, content text, primary, secondary, accent; optionally danger, warning, success and info for problems, warnings, done and information):\n```theme\n{"mode":"dark","b1":"#101820","b2":"#0c131a","b3":"#080e14","content":"#e6edf3","primary":"#4ea8de","secondary":"#7b68ee","accent":"#f2a65a","danger":"#e5645a","warning":"#e0a43a","success":"#4ec27a","info":"#5aa9e6"}\n```',
  )
}
