import { exportable } from '../zodLive.js'
import { dirty, st } from './appState.js'
import { LIVE, liveHydrate, toast } from './chatActions.js'
import { DATA } from './hitRegions.js'
import { V } from './shared.js'

/* ---------- Profile ---------- */
{
  const S = st.settings
  if (S.pfName == null) S.pfName = DATA.user.name
  if (S.pfEmail == null) S.pfEmail = 'sheri@zod.app'
  if (S.pfTitle == null) S.pfTitle = ''
  if (!S.pfColor) S.pfColor = '#6c5ce0'
  if (!S.pfTz) S.pfTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  if (!S.pfLang) S.pfLang = 'English'
}

st.seen.Profile = true

st.sessions = st.sessions || [
  ['This computer', 'Linux · Chrome · now', true],
  ['Phone', 'Paired 3 days ago', false],
  ['Work laptop', 'Windows · last seen 2 weeks ago', false],
]

const _PF_COLORS = ['#6c5ce0', '#e8b84a', '#3fa66b', '#4f86e8', '#d99a1f', '#c2557a']

export const PF_TZ = [
  'UTC',
  'Asia/Karachi',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Tokyo',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
]

export function exportMyData() {
  try {
    const data = {
      exportedAt: new Date().toISOString(),
      profile: { name: st.settings.pfName, email: st.settings.pfEmail, title: st.settings.pfTitle },
      settings: st.settings,
      routines: st.routines,
      extensions: st.ext.map((e) => ({ id: e.id, name: e.name, repo: e.repo, on: e.on })),
      chats: V.convs.map((c) => ({ title: c.title, messages: st.msgs[c.id] || [] })),
    }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
    a.download = 'zod-data.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    toast('Your data was saved as zod-data.json')
  } catch (e) {
    toast(`Could not export: ${e.message}`)
  }
}

/* the Profile page with only what is real: what the server and this account can really do */
export async function exportLive() {
  try {
    const data = await LIVE.savedDocument()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(exportable(data), null, 2)], { type: 'application/json' }))
    a.download = 'zod-data.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 4000)
    toast('Your data was saved (the model key is left out)')
  } catch (_e) {
    toast('Zod could not reach its server', null, 'danger')
  }
}

export async function clearChatsLive() {
  try {
    const r = await LIVE.clearChats()
    if (r && r.ok === false) {
      toast(r.error || 'That did not work', null, 'danger')
      return
    }
    st.msgs = {}
    V.convs.length = 0
    st.sel = ''
    st.view = 'Home'
    toast('All chats cleared')
    setTimeout(liveHydrate, 300)
    dirty()
  } catch (_e) {
    toast('Zod could not reach its server', null, 'danger')
  }
}
