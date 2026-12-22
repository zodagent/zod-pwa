// The "Git backup" section of Settings: link a private zod-backup-repo (GitHub or any Git host), back up to it, restore from it.
// Zod never sees a password: Git signs in the way it already does on this computer (gh auth login, an SSH key).
import { dirty, st } from './appState.js'
import { LIVE, startChat, toast } from './chatActions.js'
import { send } from './sendAndReply.js'
import { confirmAct } from './settingsNetwork.js'
import { V } from './shared.js'

const GIT = { v: null, t: 0, busy: '' }

async function loadGit(force) {
  if (!LIVE || GIT.busy || (!force && GIT.t && performance.now() - GIT.t < 20000)) return
  GIT.t = performance.now() || 1
  try {
    GIT.v = await LIVE.gitBackup()
    dirty()
  } catch (_e) {
    /* the row says it does not know */
  }
}

async function act(name, call, done) {
  if (GIT.busy) return
  GIT.busy = name
  dirty()
  try {
    const r = await call()
    if (!r || r.ok === false) throw new Error(r?.error || 'it did not work')
    done?.(r)
  } catch (e) {
    toast(String(e.message || e), null, 'danger')
  }
  GIT.busy = ''
  loadGit(true)
  dirty()
}

const when = (iso) => {
  const d = new Date(iso)
  return Number.isNaN(+d) ? '' : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
}

const askZod = () => {
  startChat()
  send(
    'Help me back up Zod to my own private Git repository called zod-backup-repo. Check if the GitHub CLI is installed and signed in (gh auth status). If not, walk me through gh auth login step by step. When it works, tell me to press "Create zod-backup-repo" in Settings, Git backup.',
  )
}

export function gitRows() {
  loadGit()
  const g = GIT.v,
    b = GIT.busy
  if (!g) return [{ t: 'info', l: 'Git backup', d: 'Checking…' }]
  if (!g.linked)
    return [
      {
        t: 'info',
        l: 'Not linked',
        d: g.gh
          ? g.ghUser
            ? `Signed in to GitHub as ${g.ghUser}. Zod will create a private repository named ${g.repoName} in your account.`
            : 'The GitHub CLI is installed but not signed in. Run gh auth login, or ask Zod to help.'
          : 'Link a private repository on GitHub or any Git host. Zod keeps your chats, routines and settings in it; no passwords or keys.',
      },
      ...(g.gh && g.ghUser
        ? [
            {
              t: 'button',
              l: 'Create a private repository',
              d: `${g.ghUser}/${g.repoName} on GitHub, private.`,
              label: b === 'create' ? 'Creating…' : `Create ${g.repoName}`,
              fn: () =>
                act(
                  'create',
                  () => LIVE.gitLink({ create: true }),
                  () => toast('Linked. Press Back up now.'),
                ),
            },
          ]
        : []),
      {
        t: 'input',
        l: 'Or paste a repository address',
        d: 'A private repository you made, for example https://github.com/you/zod-backup-repo',
        key: 'gitRemote',
        ph: 'https://github.com/you/zod-backup-repo',
      },
      {
        t: 'button',
        l: 'Link that address',
        d: 'Git must already be signed in to that host.',
        label: b === 'link' ? 'Linking…' : 'Link',
        fn: () =>
          act(
            'link',
            () => LIVE.gitLink({ url: st.settings.gitRemote }),
            () => toast('Linked. Press Back up now.'),
          ),
      },
      { t: 'button', l: 'Need help?', d: 'Ask Zod in a chat to get you signed in.', label: 'Ask Zod', fn: askZod },
    ]
  const rows = [
    {
      t: 'info',
      l: 'Linked',
      d: `${g.remote}${g.error ? `\n${g.error}` : ''}`,
    },
    {
      t: 'info',
      l: g.remoteNewer ? 'A newer backup is on Git' : 'Backups',
      d: g.remoteHasBackup
        ? `On Git: ${when(g.remoteAt)}.   Last from this computer: ${g.lastBackupAt ? when(g.lastBackupAt) : 'never'}.`
        : 'The repository has no backup yet.',
    },
    {
      t: 'toggle',
      l: 'Back up by itself',
      d: g.auto?.lastError
        ? `In the background, when something changed. Last try failed: ${g.auto.lastError}`
        : g.auto?.lastAt
          ? `In the background, when something changed. Last: ${when(g.auto.lastAt)}.`
          : 'In the background, when something changed.',
      get: () => st.settings.gitAutoSync !== false,
      set: (v) => {
        st.settings.gitAutoSync = v
        V.persist()
      },
    },
    {
      t: 'button',
      l: 'Back up now',
      d: 'Saves chats, routines, agents and settings to the repository.',
      label: b === 'push' ? 'Backing up…' : 'Back up now',
      fn: () =>
        act(
          'push',
          () => LIVE.gitPush(),
          (r) => toast(r.unchanged ? 'Already up to date' : 'Backed up to Git'),
        ),
    },
  ]
  if (g.remoteHasBackup)
    rows.push({
      t: 'button',
      l: 'Restore from Git',
      d: 'Replaces what Zod keeps here with the backup in the repository. Back up first if you may want this computer’s data.',
      label: b === 'pull' ? 'Restoring…' : g.remoteNewer ? 'Restore the newer backup' : 'Restore',
      danger: true,
      key: 'gitpull',
      fn: () =>
        confirmAct('gitpull', () =>
          act(
            'pull',
            () => LIVE.gitPull(),
            () => {
              toast('Restored. Reloading…')
              setTimeout(() => location.reload(), 1200)
            },
          ),
        ),
    })
  rows.push({
    t: 'button',
    l: 'Unlink',
    d: 'Forget the repository. Nothing on Git is deleted.',
    label: 'Unlink',
    fn: () => act('unlink', () => LIVE.gitUnlink()),
  })
  return rows
}
