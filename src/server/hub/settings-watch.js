// Tells the open windows when the workspace changes, whoever edited it: workspace/settings.json becomes a settings patch, any other file of the
// workspace becomes "read the files again". Also seeds the data folder's READMEs.
import { watch } from 'node:fs'
import { join } from 'node:path'
import { seedDataReadmes } from '../core/data-readmes.js'
import { dataFolder } from '../core/data-root.js'
import { publicSettings } from '../core/settings.js'

/** Starts the watcher; push(patch) is called with { settings } or { files }. Returns { close }. */
export function watchSettings(push) {
  try {
    seedDataReadmes()
  } catch {
    /* the folder is read-only: nothing to explain in it */
  }
  let last = JSON.stringify(publicSettings())
  let timer
  let filesTimer
  const sync = () => {
    const text = JSON.stringify(publicSettings())
    if (text === last) return
    last = text
    push({ settings: JSON.parse(text) })
  }
  try {
    const w = watch(join(dataFolder(), 'workspace'), { recursive: true }, (_e, file) => {
      if (file === 'settings.json') {
        clearTimeout(timer)
        timer = setTimeout(sync, 120)
        return
      }
      // any other file of the workspace changed (an editor, another agent, a script): the window reads the files again
      clearTimeout(filesTimer)
      filesTimer = setTimeout(() => push({ files: Date.now() }), 400)
    })
    w.unref?.()
    return w
  } catch {
    /* no folder yet */
    return { close() {} }
  }
}
