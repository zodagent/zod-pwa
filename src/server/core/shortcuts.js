// The shortcuts a person (or Zod) added: workspace/shortcuts.json (shared/shortcuts.js says what is in it). A file written whole, under a lock.
import { parseShortcuts, shortcutsText, withShortcut } from '../../shared/shortcuts.js'
import { withLock } from './files.js'
import { read, write } from './workspace.js'

const FILE = 'shortcuts.json'

export const readShortcuts = () => parseShortcuts(read(FILE))

/** Add a shortcut, or change the one with the same id. Returns it as kept. Throws why not. */
export function saveShortcut(s) {
  let kept
  withLock(
    'shortcuts',
    () => {
      const list = withShortcut(readShortcuts(), s)
      write(FILE, shortcutsText(list))
      kept = list.find((x) => x.id === s.id)
    },
    'saving a shortcut',
  )
  return kept
}

/** Remove one by id. Returns { removed } (null when there was none). */
export function removeShortcut(id) {
  let removed = null
  withLock(
    'shortcuts',
    () => {
      const list = readShortcuts()
      removed = list.find((x) => x.id === String(id)) || null
      if (removed) write(FILE, shortcutsText(list.filter((x) => x.id !== removed.id)))
    },
    'removing a shortcut',
  )
  return { removed }
}
