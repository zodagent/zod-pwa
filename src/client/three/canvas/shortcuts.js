import { dirty, st } from './appState.js'
import { G } from './shared.js'

// the keyboard shortcuts, as the key handler (startup.js) knows them
export const SHORTCUTS = [
  ['Ctrl K', 'Search'],
  ['Ctrl ,', 'Settings'],
  ['Alt N', 'New chat'],
  ['Ctrl E', 'Focus the message box'],
  ['Ctrl Enter', 'Send'],
  ['Ctrl \\', 'Show or hide the sidebar'],
  ['Ctrl I', 'Show the context'],
  ['Ctrl Shift K', 'Compact this chat'],
  ['Ctrl Shift A', 'Switch between Ask first and Auto'],
  ['Ctrl Shift O', 'Open a folder'],
  ['Ctrl Shift L', 'Switch light and dark'],
  ['Ctrl Shift H', 'Flip through your chats'],
  ['Ctrl B', 'Back to Home'],
  ['Alt Up / Down', 'Previous or next message'],
  ['Alt Left', 'Go back'],
  ['Tab / Shift Tab', 'Move between buttons and lists'],
  ['Arrow keys', 'Move to the next item in that direction'],
  ['Enter / Space', 'Press the highlighted item'],
  ['Esc', 'Close what is open'],
]
/** What the message box says when "Add a shortcut" is pressed: Zod finishes it with zod.app.shortcuts_save. */
export const ADD_SHORTCUT_TEXT = 'Hey Zod, add a keyboard shortcut. Keys: Ctrl Shift M. When I press it: '

G.openShortcuts = () => {
  st.modal = { type: 'shortcuts' }
  dirty()
}
