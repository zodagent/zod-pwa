import { st } from './appState.js'
import { ZD } from './demoData.js'
import { store } from './renderCore.js'
import { G, V } from './shared.js'

ZD.langs = [
  { code: 'en', name: 'English', native: 'English', dict: true },
  { code: 'es', name: 'Spanish', native: 'Español', dict: true },
  { code: 'fr', name: 'French', native: 'Français', dict: true },
  { code: 'de', name: 'German', native: 'Deutsch', dict: true },
  { code: 'pt', name: 'Portuguese', native: 'Português' },
  { code: 'it', name: 'Italian', native: 'Italiano' },
  { code: 'nl', name: 'Dutch', native: 'Nederlands' },
  { code: 'tr', name: 'Turkish', native: 'Türkçe' },
  { code: 'ru', name: 'Russian', native: 'Русский' },
  { code: 'pl', name: 'Polish', native: 'Polski' },
  { code: 'ar', name: 'Arabic', native: 'العربية', rtl: true, dict: true },
  { code: 'ur', name: 'Urdu', native: 'اردو', rtl: true, dict: true },
  { code: 'fa', name: 'Persian', native: 'فارسی', rtl: true },
  { code: 'he', name: 'Hebrew', native: 'עברית', rtl: true },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', dict: true },
  { code: 'bn', name: 'Bengali', native: 'বাংলা' },
  { code: 'zh', name: 'Chinese (Simplified)', native: '简体中文' },
  { code: 'ja', name: 'Japanese', native: '日本語' },
  { code: 'ko', name: 'Korean', native: '한국어' },
  { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia' },
  { code: 'vi', name: 'Vietnamese', native: 'Tiếng Việt' },
  { code: 'th', name: 'Thai', native: 'ไทย' },
]

export const APPS = {}

export const MODALS = {}

const ZKEYS = [
  'inst',
  'cnPol',
  'custom',
  'routines',
  'runs',
  'people',
  'groups',
  'gw',
  'proposals',
  'notes',
  'pol',
  'vaults',
  'vault',
  'todos',
  'folder',
  'threads',
  'lessons',
  'seen',
  'ext',
  'extPol',
]

if (!st.seen) st.seen = {}

{
  const z = store.get('zd', {})
  ZKEYS.forEach((k) => {
    if (z[k] !== undefined) st[k] = z[k]
  })
}

const _persist0 = V.persist

V.persist = () => {
  _persist0()
  clearTimeout(V.persist._t)
  V.persist._t = setTimeout(() => {
    const o = {}
    ZKEYS.forEach((k) => {
      o[k] = st[k]
    })
    store.set('zd', o)
  }, 350)
}

if (!st.inst) st.inst = {}

if (!st.cnPol) st.cnPol = {}

if (!st.custom) st.custom = []

if (!st.routines) st.routines = [] // the real ones come from the daemon (liveRoutines)

if (!st.runs) st.runs = []

if (!st.pol) st.pol = {}

if (!st.todos) st.todos = {}

Object.assign(st, {
  cnTab: 'Installed',
  cnCat: 'All',
  cnQ: '',
  cust: { link: '', addr: '', token: '', cmd: '' },
  rtTab: 'Calendar',
  rtSel: null,
  rtDay: null,
  rtMonth: new Date().getMonth(),
  rtYear: new Date().getFullYear(),
  runFilter: 'All',
  readyCat: 'all',
  open: {},
  bgRuns: 0,
})

/* ---------- little kit ---------- */
export const hashCol = (s) =>
  ['#e8b84a', '#4f86e8', '#3fa66b', '#d99a1f', '#7b6be0', '#e5534b', '#14a89a', '#d0498a'][
    [...String(s)].reduce((a, c) => a + c.charCodeAt(0), 0) % 8
  ]

Object.assign(G, { hashCol })
