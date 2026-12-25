// The two buttons of Settings > Decision notes. The notes are a numbers-only file on this device (traces/rows.json, kept by the hub, see browser-hub/traces.js):
// Export hands the person that file as a download, Erase deletes it. Nothing here sends it anywhere.
import { toast } from './chatActions.js'

const FILE = '/api/files/traces/rows.json'

export async function exportTraces() {
  const r = await fetch(FILE).catch(() => null)
  const text = r?.ok ? await r.text() : ''
  let count = 0
  try {
    count = JSON.parse(text).length
  } catch {}
  if (!count) return toast('No notes kept yet.')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  a.download = `zod-decision-notes-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(a.href)
  toast(`Saved ${count} notes (numbers only).`)
}

export async function eraseTraces() {
  await fetch(FILE, { method: 'DELETE' }).catch(() => null)
  toast('Notes erased.')
}
