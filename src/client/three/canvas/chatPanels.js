import { conv, dirty, msgsOf, select, st } from './appState.js'
import { LIVE, liveMode, liveRoutines, startChat } from './chatActions.js'
import { ask, plain, tiles } from './chatAsk.js'
import { daemonCard } from './chatDaemon.js'
import { headline, hintLine } from './chatMin.js'
import { fence, PANELS, TITLES } from './chatPanelTexts.js'
import { rowsCard } from './chatRows.js'
import { note } from './chatSay.js'
import './chatUiNotes.js'
import { folderLabel } from './composerPicks.js'
import { mw, rect, text } from './drawPrimitives.js'
import { openFolderPicker } from './folderInline.js'
import { shortModel } from './hitRegions.js'
import { inlineField } from './inlineField.js'
import { liveContext, liveWorkspace } from './mainLayout.js'
import { menuIntro } from './menuAbout.js'
import { setSchema } from './settingsSchema.js'
import { G, V } from './shared.js'
import { liveUpdate } from './sidebarRows.js'
import { favs, showFavsOnly } from './wallFavs.js'
import { loadList, uploadWall, wall } from './wallpaper.js'
import { tile } from './wallTile.js'

const WALL_PAGE = 18 // pictures on one page of the wallpaper picker (3 across, 6 down)
const wallGo = { v: '' } // the page number being typed
const _BAR = ['#3d7de0', '#f97316', '#14b8a6', '#f59e0b', '#8c8a84']

/** What each panel says, as the reply's markdown, and the small steps Zod "took" to get it. */
/** The choices of a menu, kept for the block that draws them (a choice is a function, so it cannot travel as text). */
const MENUS = new Map()
let menuSeq = 0

/** A menu (the folder's, a chat's, the app's) as an answer in the chat: one row per choice. */
function chatMenu(items, intro) {
  const id = ++menuSeq
  MENUS.set(id, items)
  if (MENUS.size > 40) MENUS.delete(MENUS.keys().next().value)
  const title = items.find((i) => i.hd)?.hd
  PANELS.menu = {
    ask: title
      ? title.toLowerCase().replace(/^./, (c) => c.toUpperCase())
      : items.about
        ? `Options for ${items.about.short}`
        : 'Options',
    follow: [],
    md: () => `${intro || menuIntro(items.about)}\n\n\`\`\`zod-menu\n${JSON.stringify({ id })}\n\`\`\``,
  }
  chatPanel('menu')
}
G.chatMenu = chatMenu
G.menuItems = (id) => MENUS.get(id) // chatUiNotes.js tells the model what a menu card offers

const TAB_KIND = ['context', 'notifications', 'settings', 'wallpaper', 'shortcuts', 'update']

/** Open a panel as an answer in the chat: in the chat that is open, or in a new one when none is. */
function chatPanel(kind, only, said) {
  kind = typeof kind === 'number' ? TAB_KIND[kind] : kind
  const p = PANELS[kind]
  if (!p) return
  st.menu = null
  st.modal = null
  // in a chat, a screen opens in that chat (so you can go on talking about it); from Home or a page it opens in a chat of its own, found again when asked for again
  if (kind === 'context' || kind === 'menu' || (st.view === 'chat' && conv(st.sel))) {
    if (st.view !== 'chat' || !conv(st.sel)) startChat()
  } else {
    const own = V.convs.find((c) => c.panelKind === kind)
    if (own) select(own.id)
    else {
      startChat()
      const c = conv(st.sel)
      Object.assign(c, { title: TITLES[kind] || p.ask, panelKind: kind, fresh: false })
    }
  }
  const id = st.sel,
    now = Date.now()
  if (kind === 'wallpaper' && !wall.list.length && !wall.listLoading) loadList(false)
  if (kind === 'update') liveUpdate(true)
  if (kind === 'routines') liveRoutines()
  if (kind === 'connectors' || kind === 'context') liveContext()
  if (kind === 'context') liveWorkspace(true)
  if (kind === 'folder') G.refreshFolder?.()
  const msgs = msgsOf(id)
  const key = `${kind}:${only || '*'}`
  if (msgs.at(-1)?.panelKey === key) return showLast() // the same screen is already the last message: pressing again does not stack another
  msgs.push({ r: 'u', t: said || p.ask, ts: now, local: true })
  if (kind === 'settings' && !only) return overview()
  msgs.push({
    r: 'a',
    t: p.md(only),
    thinking: false,
    ts: now + 1,
    model: st.model,
    follow: p.follow,
    local: true,
    panelKey: key,
  })
  st.stick = true
  st.chatSc = Infinity
  dirty()
}

/** The screen asked for is already the last message: bring it into view instead of adding it again. */
function showLast() {
  st.stick = true
  st.chatSc = Infinity
  dirty()
}

/** Zod says one message at once (no typing out): the answers it can give are under it. `key` names the screen, so it is not stacked twice in a row. */
function say1(t, follow, key = '') {
  msgsOf(st.sel).push({
    r: 'a',
    t,
    thinking: false,
    ts: Date.now(),
    model: st.model,
    follow,
    local: true,
    ...(key ? { panelKey: key } : {}),
  })
  st.stick = true
  st.chatSc = Infinity
  dirty()
}

/** "What changed in the last version?": answered from the release notes the build ships in version.json, never sent to a model (it has no changelog and would ask which project). */
async function updateNotes() {
  let n = null
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: 'no-store' })
    n = r.ok ? (await r.json())?.notes : null
  } catch (_e) {
    n = null
  }
  const items = Array.isArray(n?.items) ? n.items : []
  say1(
    items.length
      ? `These are the newest release notes I have, for **v${n.version}**${n.date ? ` (${n.date})` : ''}:\n\n${items.map((i) => `- ${i}`).join('\n')}`
      : 'I have no release notes to show here. The page only knows its version number, which is on the update card above.',
    [],
    'update:notes',
  )
}
/** "Mark everything as read": the card's own button, said in the chat (the model has no tool for notifications). */
function markAllRead() {
  const unread = (st.notes || []).filter((n) => n.unread)
  for (const n of unread) n.unread = false
  LIVE?.noteOp('readAll').catch(() => {})
  say1(
    unread.length ? `I marked all ${unread.length} notifications as read.` : 'Nothing was unread.',
    [],
    'notifications:readall',
  )
}
PANELS.notifications.follow = [
  { label: 'Mark everything as read', key: 'notifications:readall', run: markAllRead },
  'Why did that routine fail?',
]
PANELS.update.follow = [{ label: 'What changed in the last version?', key: 'update:notes', run: updateNotes }]

const ICONS = {
  theme: 'sun',
  chat: 'chat',
  wallpaper: 'image',
  language: 'globe',
  browser: 'monitor',
  approvals: 'shield',
  provider: 'cpu',
  gitbackup: 'branch',
  folder: 'folder',
}

/** Where one group stands, in a few words: its first two answers. */
function standing(g) {
  const bits = []
  for (const r of g.rows) {
    if (bits.length > 1) break
    if (r.show && !r.show()) continue
    if (r.t === 'toggle') bits.push(`${r.l} ${r.get() ? 'on' : 'off'}`)
    else if (r.t === 'seg' || r.t === 'select') bits.push(String(r.get()))
  }
  return bits.join(' · ') || g.desc || ''
}

/** Settings is a conversation, not a wall of controls: Zod says where things stand, and each group is a tile to open (or say what you want). */
function overview() {
  say1(
    `Here are your settings, by what they do. Press a tile to see and change that group, or just tell me in your own words, for example *make it light* or *turn the sound off*, and I will do it and say what I did.\n\n${fence('zod-tiles')}`,
    [],
    'settings:*',
  )
}

/** The overview: the things people change most as answers right there, then a tile for each group with where it stands. */
function tilesCard(_b, X, c, width) {
  const S = st.settings,
    groups = setSchema().filter((s) => s.rows?.length),
    set = (k, v, said) => () => {
      S[k] = v
      V.persist()
      dirty()
      note('success', said)
    },
    list = groups.map((g) => ({
      icon: ICONS[g.id],
      title: g.title,
      sub: g.id === 'provider' && LIVE && !st.linked ? 'Needs a model: not linked yet' : standing(g),
      warn: g.id === 'provider' && LIVE && !st.linked,
      fn: () => G.answer({ label: g.title, key: `settings:${g.id}`, run: () => group(g.id) }),
    }))
  return plain(X, c, width, (x, y, w) => {
    const h = ask(
      x,
      y,
      w,
      [
        { head: 'QUICK CHANGES' },
        {
          id: 'qk0',
          chips: [
            {
              label: S.sound !== false ? 'Sound on' : 'Sound off',
              on: S.sound !== false,
              fn: set(
                'sound',
                S.sound === false,
                S.sound === false ? 'Sound effects are on.' : 'Sound effects are off.',
              ),
            },
            {
              label: S.wallOn !== false ? 'Wallpaper on' : 'Wallpaper off',
              on: S.wallOn !== false,
              fn: set(
                'wallOn',
                S.wallOn === false,
                S.wallOn === false ? 'The wallpaper is showing.' : 'The wallpaper is hidden.',
              ),
            },
            {
              label: st.mode === 'Auto' ? 'Runs on its own' : 'Asks first',
              on: st.mode === 'Ask',
              fn: () => {
                const m = st.mode === 'Ask' ? 'Auto' : 'Ask'
                liveMode(m)
                note(
                  'success',
                  m === 'Ask' ? 'I will ask before I change anything.' : 'I will go ahead without asking.',
                )
              },
            },
          ],
        },
        { head: 'EVERYTHING, BY WHAT IT DOES' },
      ],
      'qk',
    )
    return h + tiles(x, y + h, w, list, 'stl')
  })
}

/** One group of settings, as a short message: its heading and questions, then where to go next. */
function group(id) {
  const all = setSchema().filter((s) => s.rows?.length),
    i = all.findIndex((s) => s.id === id)
  if (i < 0) return
  const next = all[(i + 1) % all.length],
    prev = all[(i + all.length - 1) % all.length]
  say1(
    `${fence('zod-settings', { section: id })}\n${id === 'theme' ? `${fence('zod-themes')}\n` : ''}Press any answer and I change it at once, then tell you. Where to next?`,
    [
      { label: '← All settings', key: 'settings:*', run: overview },
      { label: `Next: ${next.title}`, key: `settings:${next.id}`, run: () => group(next.id) },
      ...(prev.id !== next.id
        ? [{ label: `Back: ${prev.title}`, key: `settings:${prev.id}`, run: () => group(prev.id) }]
        : []),
    ],
    `settings:${id}`,
  )
}

G.chatPanel = chatPanel
G.panelBlock = (b, X, c, width) => panelBlock(b, X, c, width)

/* ---------- the blocks ---------- */

/** One card around a block's content. `build(x, y, w)` draws and returns its height; it is measured first (dry) so the card fits it. */
function _card(X, c, width, build, bg = '#222221') {
  const top = c - 12,
    pad = 16,
    was = V.dry
  V.dry = true
  const inner = build(X + pad, top + pad, width - pad * 2, 'm')
  V.dry = was
  const h = inner + pad * 2
  rect(X, top, width, h, bg, { r: 12, stroke: '#33332f' })
  build(X + pad, top + pad, width - pad * 2, `${Math.round(top)}`)
  return { c: top + h + 20, bottom: top + h }
}

const json = (b) => {
  try {
    return JSON.parse(b.text)
  } catch {
    return null
  }
}

const _clip = (t, w, size, weight) => {
  let l = String(t || '').replace(/\s+/g, ' ')
  const full = l
  while (mw(l, size, weight) > w && l.length > 4) l = l.slice(0, -2)
  return l + (l !== full ? '…' : '')
}

function settingsCard(b, X, c, width) {
  const j = json(b)
  if (!j?.section) return null
  const sec = setSchema().find((s) => s.id === j.section)
  if (!sec) return null
  // the theme panel is the decision model's: no Appearance row and no colour list in it
  return rowsCard(
    X,
    c,
    width,
    sec.rows.filter((r) => !(j.section === 'theme' && ['Color theme', 'Appearance'].includes(r.l))),
    j.section,
    j.section === 'theme' ? undefined : { big: sec.title, icon: ICONS[sec.id], hint: sec.desc },
  )
}

function sessionCard(_b, X, c, width) {
  const rows = [
    {
      t: 'button',
      l: 'Folder',
      d: folderLabel(),
      label: 'Choose',
      fn: () => {
        note('info', 'The folder list is open. Pick the folder I should work in and I will tell you when it is set.')
        openFolderPicker()
      },
    },
    {
      t: 'button',
      l: 'Model',
      d: shortModel(st.model),
      label: 'Change',
      fn: () => {
        note('info', 'Here are the model and provider settings.')
        chatPanel('settings', 'provider')
      },
    },
    {
      t: 'seg',
      l: 'Mode',
      d: 'Ask first, or run on its own.',
      opts: [
        ['Ask', 'Ask'],
        ['Auto', 'Auto'],
      ],
      get: () => st.mode,
      set: (v) => {
        liveMode(v)
        V.persist()
      },
    },
  ]
  return rowsCard(X, c, width, rows, 'session')
}

function menuCard(b, X, c, width) {
  const items = MENUS.get(json(b)?.id)
  if (!items) return null
  const groups = []
  let cur = null
  for (const it of items) {
    if (it.hd) {
      cur = { chips: [] }
      groups.push({ head: it.hd }, cur)
      continue
    }
    if (!cur) {
      cur = { chips: [] }
      groups.push(cur)
    }
    cur.chips.push({
      label: it.label,
      on: !!it.on,
      danger: !!it.danger,
      fn: () => {
        it.fn?.()
        if (!it.quiet) note(it.danger ? 'warning' : 'success', `${it.label}: done.`)
        dirty()
      },
    })
  }
  return plain(X, c, width, (x, y, w) => ask(x, y, w, groups, 'pm'))
}

function wallCard(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const S = st.settings,
      only = !!st.wallFavOnly,
      all = only ? favs() : [...new Set([...(st.uploads || []), ...wall.list])],
      page = Math.max(1, Math.floor(st.wallPage || 1)),
      want = (page + 1) * WALL_PAGE, // the page asked for, and the next one so it is ready
      known = Math.max(1, Math.ceil(all.length / WALL_PAGE)),
      more = !only && !wall.noMore, // the library has more pictures than are loaded yet
      yes = (k, v, said) => () => {
        S[k] = v
        V.persist()
        dirty()
        note('success', said)
      }
    st.wallN = want // how many pictures to keep ready (wallpaper.js)
    // the library is asked for more until there are as many as are wanted (or there are no more)
    if (!V.dry && !only && all.length < want && !wall.listLoading && !wall.noMore) loadList(true)
    // a headline, then the choices as plain words: show or hide, match the app to the picture, add your own
    let head = headline(
      x,
      y,
      w,
      S.wallOn === false ? 'Wallpaper hidden' : `Wallpaper on, ${all.length}${wall.noMore ? '' : '+'} pictures`,
      S.wallOn === false ? '#55534e' : '#3fb97a',
    )
    // one row of plain choices (what each picture does is on the picture itself: favourite, app wallpaper, desktop wallpaper)
    head += hintLine(
      x,
      y + head,
      w,
      [
        { label: 'Wallpaper:', dim: true },
        { label: 'On', on: S.wallOn !== false, fn: yes('wallOn', true, 'The wallpaper is showing.') },
        { label: 'Off', on: S.wallOn === false, fn: yes('wallOn', false, 'The wallpaper is hidden.') },
        { label: 'Show:', dim: true },
        { label: 'All', on: !only, fn: () => showFavsOnly(false) },
        { label: `♥ Favourites (${favs().length})`, on: only, fn: () => showFavsOnly(true) },
        { label: 'App colours from the picture:', dim: true },
        {
          label: 'On',
          on: !!S.wallTheme,
          fn: yes('wallTheme', true, 'The app now takes its colours from the picture.'),
        },
        { label: 'Off', on: !S.wallTheme, fn: yes('wallTheme', false, 'The app keeps its own colours.') },
        {
          label: 'Add your own',
          fn: () => {
            note('info', 'Choose a picture or video on your computer. I will tell you when it is set.')
            uploadWall()
          },
        },
      ],
      'pwa',
    )
    if (wall.note) head += hintLine(x, y + head, w, [{ label: String(wall.note), dim: true }], 'pwi')
    const cols = 3,
      gap = 8,
      tw = Math.floor((w - gap * (cols - 1)) / cols),
      th = Math.round(tw * 0.62)
    let yy = y + head + 4
    if (!all.length) {
      text(
        only
          ? 'No favourites yet: tap the heart on a picture.'
          : wall.listLoading
            ? 'Loading wallpapers…'
            : wall.listErr
              ? 'Could not load wallpapers.'
              : 'No wallpapers found.',
        x,
        yy + 12,
        {
          size: 13,
          color: '#8c8a84',
        },
      )
      yy += 30
    }
    const shown = all.slice((page - 1) * WALL_PAGE, page * WALL_PAGE)
    shown.forEach((u, i) => {
      const own = (st.uploads || []).includes(u)
      tile(u, `pwt${i}`, x + (i % cols) * (tw + gap), yy + Math.floor(i / cols) * (th + gap), tw, th, own, true)
    })
    yy += Math.ceil(shown.length / cols) * (th + gap) + 4
    if (page > known && !more && all.length) st.wallPage = known // a page that is not there any more: the last one
    // the pager: Previous, the pages near this one, Next, and a box to type a page number
    const goto = (p) => {
      st.wallPage = Math.max(1, Math.min(more ? 9999 : known, Math.floor(p) || 1))
      dirty()
    }
    const near = [1, page - 2, page - 1, page, page + 1, page + 2, more ? 0 : known].filter(
      (p, i, a) => p >= 0 && (p === 0 || (p >= 1 && p <= (more ? 9999 : known))) && a.indexOf(p) === i,
    )
    /** @type {{ label: string, dim?: boolean, on?: boolean, fn?: () => unknown }[]} */
    const items = [{ label: '‹ Previous', dim: page <= 1, fn: () => page > 1 && goto(page - 1) }]
    let last = 0
    for (const p of near.sort((m, k) => (m || 1e9) - (k || 1e9))) {
      if (p === 0) {
        items.push({ label: '…', dim: true })
        continue
      }
      if (last && p - last > 1) items.push({ label: '…', dim: true })
      items.push({ label: String(p), on: p === page, fn: () => goto(p) })
      last = p
    }
    const hasNext = page < known || more
    items.push({ label: 'Next ›', dim: !hasNext, fn: () => hasNext && goto(page + 1) })
    let tail = hintLine(x, yy, w, items, 'pwp')
    const total = `${all.length}${more ? '+' : ''}`
    tail += hintLine(
      x,
      yy + tail,
      w,
      [
        {
          label: wall.listLoading
            ? 'Loading pictures…'
            : `Page ${page} of ${more ? `${known}+` : known} · ${total} pictures · ${WALL_PAGE} on a page`,
          dim: true,
        },
      ],
      'pwq',
    )
    // go to a page by typing its number
    wallGo.onEnter = () => {
      const p = Number(String(wallGo.v).replace(/\D/g, ''))
      wallGo.v = ''
      st.kb = null
      if (p >= 1) goto(p)
      else note('info', 'Type a page number, for example 12.')
    }
    text('Go to page', x, yy + tail + 13, { size: 12.5, color: '#8c8a84' })
    inlineField(x + 78, yy + tail, 70, wallGo, 'v', 'pwg', { placeholder: 'number' })
    tail += hintLine(x + 160, yy + tail, w - 160, [{ label: 'Go', on: true, fn: () => wallGo.onEnter() }], 'pwk') + 6
    return yy + tail - y
  })
}

const BLOCKS = {
  'zod-daemon': daemonCard,
  'zod-wallpapers': wallCard,
  'zod-settings': settingsCard,
  'zod-tiles': tilesCard,
  'zod-session': sessionCard,
  'zod-menu': menuCard,
}

/** Draw a panel block, or return null when it is not one (or is still being typed: then a quiet placeholder holds its place). */
function panelBlock(b, X, c, width) {
  const fn = G.viewBlocks?.[b.lang] || BLOCKS[b.lang]
  if (!fn) return null
  if (b.lang === 'zod-settings' && !json(b)?.section) return null // the old form, a list of controls, is drawn by settingsBlock.js
  if (!json(b)) {
    const top = c - 12
    rect(X, top, width, 44, '#1b1b1a', { r: 12, stroke: '#33332f' })
    return { c: top + 64, bottom: top + 44 }
  }
  return fn(b, X, c, width) // a screen of the app (settings, shortcuts, notifications...) is drawn whole at once: only a model's words are typed out
}
