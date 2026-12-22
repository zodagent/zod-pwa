// "Ask Zod to do it": every place in the app that has something Zod can do for you puts the request into the message box, ready to read,
// change and send. Nothing is sent from here: the person presses send.
import { dirty, select, st } from './appState.js'
import { G } from './shared.js'

/** a request in a chat that already exists (the chat is opened first) */
function askZodIn(chatId, text) {
  select(chatId)
  st.input = text
  st.kb = 'input'
  st.caret = true
  dirty()
}

G.askZodIn = askZodIn
