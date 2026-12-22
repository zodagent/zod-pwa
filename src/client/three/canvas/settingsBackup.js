// Settings > Backup: back up Zod (chats, notes, routines, settings) into a folder on this computer, and restore from it. The daemon writes the files, so
// without a paired daemon the page says so and offers its download instead.
import { dirty, st } from './appState.js'
import { toast } from './chatActions.js'
import { openDownload } from './daemonNeeded.js'
import { confirmAct } from './settingsNetwork.js'
import { G, V } from './shared.js'

const B = { v: null, t: 0, busy: '', dirs: [], dt: 0, dsig: '' }
const GREEN = '#4ec27a'
const AMBER = '#d99a1f'

async function post(path, body) {
  const r = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  })
  return r.json()
}

async function load(force) {
  if (!force && B.t && performance.now() - B.t < 5000) return
  B.t = performance.now() || 1
  try {
    B.v = await post('/api/backup', { folder: st.settings.backupFolder })
  } catch {
    B.v = { ok: false, error: 'The app could not be reached.' }
  }
  dirty()
}

/** The sub-folders of a path, as the daemon lists them, written as ~/… when they are under the home folder. */
async function dirsAt(path) {
  try {
    const r = await (await fetch(`/api/workspace/browse?path=${encodeURIComponent(path)}`)).json()
    const tidy = (p) => (r.home && p.startsWith(r.home) ? `~${p.slice(r.home.length)}` : p)
    return r.ok ? (r.dirs || []).map((d) => tidy(`${r.path.replace(/\/$/, '')}/${d}`)) : []
  } catch {
    return []
  }
}

/** The folders to pick from: those in the home folder and in the folder above the one typed. */
async function loadDirs() {
  const typed = String(st.settings.backupFolder || '').trim()
  const sig = `${typed}|${B.v?.paired}`
  if (!B.v?.paired || (B.dsig === sig && performance.now() - B.dt < 15000)) return
  B.dsig = sig
  B.dt = performance.now() || 1
  const parent = typed.replace(/[\\/][^\\/]*$/, '')
  const lists = await Promise.all([dirsAt(''), parent && parent !== typed ? dirsAt(parent) : []])
  B.dirs = [...new Set(lists.flat())].sort()
  dirty()
}

async function act(name, path, done) {
  if (B.busy) return
  if (B.v && !B.v.paired) return toast(B.v.error || 'Backup needs the Zod daemon.', null, 'warning')
  B.busy = name
  dirty()
  try {
    const r = await post(path, { folder: st.settings.backupFolder })
    if (r.ok) done(r)
    else toast(r.error || 'That did not work.', null, 'danger')
  } catch {
    toast('The app could not be reached.', null, 'danger')
  }
  B.busy = ''
  void load(true)
}

export function backupRows() {
  void load()
  void loadDirs()
  const v = B.v
  const rows = []
  if (!v) rows.push({ t: 'info', l: 'Backup', value: 'Checking…', valueColor: '#8c8a84', d: '' })
  else if (!v.paired)
    rows.push(
      {
        t: 'info',
        l: 'Backup',
        value: 'Needs the daemon',
        valueColor: AMBER,
        d: 'The desktop daemon writes the backup files. Install it and pair it, then this works.',
      },
      {
        t: 'button',
        l: 'Install the desktop daemon',
        d: 'One command; the download page has it for your system.',
        label: 'Open the download page',
        fn: openDownload,
      },
    )
  else
    rows.push({
      t: 'info',
      l: 'Backup',
      value: 'Ready',
      valueColor: GREEN,
      d: v.last
        ? `Newest in the folder: ${v.last}`
        : v.folder
          ? 'No backup in that folder yet.'
          : 'Choose a folder below.',
    })
  rows.push(
    v?.paired
      ? {
          t: 'select',
          l: 'Backup folder',
          d: 'Type to search the folders on this computer, or type a new path (it is made if it is not there). Each backup is one file in it.',
          custom: true,
          noun: 'folders',
          key: 'backupFolder',
          wide: true,
          cap: 6,
          opts: B.dirs,
          get: () => st.settings.backupFolder || '',
          set: (x) => {
            st.settings.backupFolder = x
            V.persist()
            void load(true)
          },
        }
      : {
          t: 'input',
          l: 'Backup folder',
          d: 'A folder on this computer, for example ~/Zod backup.',
          key: 'backupFolder',
          ph: '~/Zod backup',
        },
    ...(v?.paired
      ? [
          {
            t: 'button',
            l: 'Browse folders',
            d: 'Look through the folders on this computer, open sub-folders, go back up, and choose one.',
            label: 'Browse',
            fn: () =>
              G.browseFor?.('the backup', (path, home) => {
                st.settings.backupFolder = home && path.startsWith(home) ? `~${path.slice(home.length)}` : path
                V.persist()
                toast(`Backups will go to ${st.settings.backupFolder}.`, null, 'success')
                void load(true)
                G.chatPanel('settings', 'backup')
              }),
          },
        ]
      : []),
    {
      t: 'button',
      l: 'Back up now',
      d: 'Chats, notes, routines and settings, never keys.',
      label: B.busy === 'run' ? 'Backing up…' : 'Back up',
      fn: () =>
        void act('run', '/api/backup/run', (r) =>
          toast(
            `Backed up ${r.files} files to ${r.file}${r.skipped ? ` (${r.skipped} left out: they held something key-shaped)` : ''}.`,
            null,
            'success',
          ),
        ),
    },
    {
      t: 'button',
      l: 'Restore the newest backup',
      d: 'Puts the files of the newest backup in the folder back. Files with the same name are replaced; nothing else is removed.',
      label: B.busy === 'restore' ? 'Restoring…' : 'Restore',
      fn: () =>
        confirmAct('backup-restore', () =>
          act('restore', '/api/backup/restore', (r) => {
            toast(`Restored ${r.files} files from ${r.file}. Reloading…`, null, 'success')
            setTimeout(() => location.reload(), 1200)
          }),
        ),
    },
  )
  return rows
}
