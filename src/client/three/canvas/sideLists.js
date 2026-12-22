// The sidebar's two lists: what is installed (connectors), and what was made (routines). Each folds open in the sidebar;
// making a connector or routine is done by hand (a file in the workspace, or by asking in a chat).
import { dirty, st } from './appState.js'
import { liveRoutines } from './chatActions.js'
import { CX, liveContext } from './mainLayout.js'
import { newChat } from './newChat.js'

// (the sidebar shows no lists now: Connectors and Routines are still reached from the quick menu, the command palette and the pages)
export const SIDE_LISTS = []

/** the rows of one list: { id, name, on (dot lit), open (a click does something) } */
export function listItems(key) {
  if (key === 'connectors')
    return (CX.servers || []).map((s) => ({ id: s.id, name: s.name || s.id, on: s.status === 'connected' }))
  return (st.routines || []).map((r) => ({ id: r.id, name: r.title, on: r.on }))
}

function loadList(key) {
  if (key === 'connectors') liveContext()
  else if (key === 'routines') liveRoutines()
}

export function toggleList(key) {
  st.xopen = { ...(st.xopen || {}), [key]: !st.xopen?.[key] }
  if (st.xopen[key]) loadList(key)
  dirty()
}

export function openItem(_key, _it) {}

const ASK = {
  routines: ['New routine', 'Make a routine that '],
  connectors: ['New connector', 'Install a connector for '],
}
export const newLabel = (key) => ASK[key][0]

/** a new routine or connector starts a chat with the first words already typed: finish the sentence and the agent makes it */
/** a new chat with the first words already typed (finish the sentence, or press send) */
export function startWith(first) {
  newChat()
  st.input = first
  st.kb = 'input'
  st.caret = true
  dirty()
}

export function newInChat(key) {
  newChat()
  st.input = ASK[key][1]
  st.caret = true
  dirty()
}
