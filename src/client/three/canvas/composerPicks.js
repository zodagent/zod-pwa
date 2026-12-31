// The name of the folder Zod works in, for the places that show it (the sidebar pill, the composer's bar). Pressing one opens folderInline.js.

import { conv, folderNow, projById, projOfConv, st } from './appState.js'

const base = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p)

/** the name on the folder chip */
export const folderLabel = () =>
  projById(projOfConv(conv(st.sel)))?.name || (folderNow() ? base(folderNow()) : 'No folder')

/** The folder the switch in the composer's bar goes back to: the one left last, else the newest one added ('' when there is none). */
export const lastFolder = () => st.lastFolder || st.projects.filter((p) => p.folder).at(-1)?.folder || ''
export const lastFolderLabel = () => (lastFolder() ? base(lastFolder()) : 'Choose a folder')
