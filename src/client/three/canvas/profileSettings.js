import { dirty, st } from './appState.js'
import { LIVE, liveMode, toast } from './chatActions.js'
import { DATA } from './hitRegions.js'
import { clearChatsLive, exportLive, exportMyData, PF_TZ } from './profilePage.js'
import { V } from './shared.js'

function liveProfSecs(secs) {
  const drop = (sec, labels) => {
    sec.rows = sec.rows.filter((r) => !labels.includes(r.l))
  }
  secs.forEach((sec) => {
    if (sec.id === 'account') drop(sec, ['Role', 'Time zone', 'Language'])
    else if (sec.id === 'work') {
      drop(sec, ['Effort'])
      sec.rows = sec.rows.map((r) =>
        r.l === 'Default model'
          ? {
              t: 'input',
              l: 'Model',
              d: 'The model name your provider serves. Used for every new chat.',
              key: 'llmModel',
              ph: 'openrouter/free',
            }
          : r.l === 'Mode'
            ? {
                ...r,
                set: (v) => {
                  liveMode(v)
                },
              }
            : r,
      )
    } else if (sec.id === 'notify') drop(sec, ['Only errors and approvals'])
    else if (sec.id === 'data') {
      drop(sec, ['Keep chats on this device only'])
      sec.rows.forEach((r) => {
        if (r.l === 'Export my data') {
          r.fn = exportLive
          r.d = 'A JSON file with your chats, routines and settings. The model key is left out.'
        }
        if (r.l === 'Clear all chats') {
          r.fn = clearChatsLive
          r.d = 'Removes every chat from Zod. Routines and settings stay.'
        }
      })
    }
  })
  return secs
}

function _profSchema() {
  const S = st.settings,
    set_ = (k) => (v) => {
      S[k] = v
      V.persist()
      dirty()
    },
    tg = (l, d, k, def) => ({ t: 'toggle', l, d, get: () => (S[k] == null ? !!def : S[k]), set: set_(k) })
  const secs = [
    {
      id: 'account',
      cat: 'ACCOUNT',
      title: 'About you',
      rows: [
        { t: 'input', l: 'Display name', d: 'What Zod calls you.', key: 'pfName' },
        { t: 'input', l: 'Role', d: 'Optional. Helps Zod write for the right audience.', key: 'pfTitle' },
        {
          t: 'select',
          l: 'Time zone',
          d: 'Routines run on this clock.',
          opts: PF_TZ,
          get: () => S.pfTz,
          set: set_('pfTz'),
        },
        {
          t: 'select',
          l: 'Language',
          d: 'The language Zod writes in.',
          opts: [
            'English',
            'Español',
            'Français',
            'Deutsch',
            'Português',
            'العربية',
            'اردو',
            'हिन्दी',
            '日本語',
            '中文',
          ],
          get: () => S.pfLang,
          set: set_('pfLang'),
        },
      ],
    },
    {
      id: 'work',
      cat: 'PREFERENCES',
      title: 'How Zod works for you',
      rows: [
        {
          t: 'seg',
          l: 'Mode',
          d: 'Ask before acting, act on its own, or plan first.',
          opts: DATA.modes.map((m) => [m, m]),
          get: () => st.mode,
          set: (v) => {
            st.mode = v
            V.persist()
            dirty()
          },
        },
        {
          t: 'seg',
          l: 'Effort',
          d: 'How hard it thinks before it answers.',
          opts: DATA.efforts.map((m) => [m, m]),
          get: () => st.effort,
          set: (v) => {
            st.effort = v
            V.persist()
            dirty()
          },
        },
        {
          t: 'select',
          l: 'Default model',
          d: 'Used for every new chat.',
          opts: DATA.models,
          get: () => st.model,
          set: (v) => {
            st.model = v
            V.persist()
            dirty()
          },
        },
      ],
    },
    {
      id: 'notify',
      cat: 'PREFERENCES',
      title: 'Notifications',
      rows: [
        tg('Only errors and approvals', 'Stay quiet unless something needs you.', 'pfQuiet', false),
        tg('Sound', 'A soft tone with each notification.', 'sound', true),
      ],
    },
    {
      id: 'data',
      cat: 'DATA',
      title: 'Your data',
      rows: [
        tg(
          'Keep chats on this device only',
          'Nothing is sent anywhere except to the model you choose.',
          'pfLocal',
          true,
        ),
        {
          t: 'button',
          l: 'Export my data',
          d: 'A JSON file with your settings, routines and chats.',
          label: 'Export',
          fn: exportMyData,
        },
        {
          t: 'button',
          l: 'Clear all chats',
          d: 'Removes every message from this device. Settings stay.',
          label: 'Clear chats',
          danger: true,
          key: 'pfclear',
          fn: () => {
            st.msgs = {}
            V.persist()
            toast('All chats cleared')
            dirty()
          },
        },
      ],
    },
  ]
  return LIVE ? liveProfSecs(secs) : secs
}
