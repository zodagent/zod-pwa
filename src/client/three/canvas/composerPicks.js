// The name of the folder Zod works in, for the places that show it (the sidebar pill, the composer's bar). Pressing one opens folderInline.js.

import { projById, st } from './appState.js'

const base = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p)

/** the name on the folder chip */
export const folderLabel = () =>
  projById(st.proj)?.name || (st.settings.workFolder ? base(st.settings.workFolder) : 'No folder')
