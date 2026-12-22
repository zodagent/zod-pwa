// The two big pickers of the composer, in the slash-command style with search: the model (what the linked provider offers) and the folder Zod
// works in (the ones used before, then any folder on this computer, browsed one level at a time).

import { projById, st } from './appState.js'
import { G } from './shared.js'

const base = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p)

/** the name on the folder chip */
export const folderLabel = () =>
  projById(st.proj)?.name || (st.settings.workFolder ? base(st.settings.workFolder) : 'No folder')

/** The model and folder buttons: each is a choice made in the chat (chatPickers.js). */
export const openFolderPick = () => G.chatPanel('folder')
