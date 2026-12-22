// Choosing the folder Zod works in: it is a choice made in the chat (chatPickers.js). The palette, Ctrl Shift O and the menus land here.
import { G } from './shared.js'

export function openFolderPicker() {
  G.chatPanel('folder')
}
