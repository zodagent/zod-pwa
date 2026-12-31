import { conv, dirty, H_, msgsOf, navBack, select, st } from './appState.js'
import { LIVE, toast } from './chatActions.js'
import { relaysOn, relayWord } from './daemonNeeded.js'
import { rect } from './drawPrimitives.js'
import { DATA, hit, icon } from './hitRegions.js'
import { ago, cnAll, goPage } from './pageWidgets.js'
import { PLACES } from './placesAndSplash.js'
import { paletteItems } from './sendAndReply.js'
import { setSchema } from './settingsSchema.js'
import { G, V } from './shared.js'
import { clamp } from './uiControls.js'

export function openSettings(sec) {
  // Settings is the right panel's Settings tab (full height, one panel at a time), whatever is open
  st.menu = null
  st.modal = null
  G.chatPanel('settings', sec || undefined)
}

function edgePanels(_cx0, _cw0) {
  return /* removed: no side slots */
}

/** A side panel over the app (wallpapers, settings, teams, connectors…): slides in from the right under a light dim; a press outside or the cross closes it. */
function panelShell(m, body) {
  const k = clamp((performance.now() - (m.t0 || 0)) / 240, 0, 1),
    e = 1 - (1 - k) ** 3,
    Ws = V.W,
    Hs = V.H,
    phone = Ws < 700, // on a phone a panel fills the whole screen
    PW = phone ? Ws : Math.min(m.wide ? 640 : 560, Ws - 24),
    PHmax = phone ? Hs : Math.min(Hs - 72, m.tall ? 760 : 660),
    PH = phone ? Hs : m.fit ? Math.round(clamp(m.fit(PW), 300, PHmax)) : PHmax,
    top = phone ? 0 : Math.round((Hs - PH) / 2),
    px = phone ? 0 : Math.round(Ws - PW - 14 + (1 - e) * (PW + 44))
  // like the wallpapers: centred, joined to the window's edge by a bulge of the wallpaper's own carve (rounded inside and out), no dim behind.
  // It stays open (and the app under it stays usable) until the cross, Esc or its shortcut closes it; opening another panel replaces it.
  st.notches[8] = [px, top, PW + 14 + 44, PH]
  V.W = PW
  V.H = PH
  V.PGY = top
  V.OX = px
  V.FULLP = phone // inside the panel V.W is the panel's own width: this says it is the whole screen
  body()
  V.FULLP = false
  V.OX = 0
  V.PGY = 0
  V.W = Ws
  V.H = Hs
  if (k < 1) dirty()
}

const inPanel = () => ['settings', 'page', 'search'].includes(st.modal?.type)

export function fpChrome() {
  // beside a chat the page panel starts under the top bar (y 40 on screen) whatever the page's own offset is
  const pan = inPanel(),
    top0 = V.SPLIT && !pan ? 40 - V.PGY : 0
  rect(0, top0, V.W, V.H - top0, pan ? '#1d1c1b' : '#1f1f1e', { r: V.SPLIT ? 14 : pan && !V.FULLP ? 22 : 0 })
  hit(0, top0, V.W, V.H - top0, 'fpbg', () => {}, { cur: 'default' })
  {
    const [c0, w0] = fpCol()
    edgePanels(c0, w0)
  }
}

export function fpClose() {
  const pan = inPanel(),
    cy = V.SPLIT && !pan ? 20 - V.PGY : 28
  icon('close', V.W - 30, cy, 16, H_('fpx') ? '#ffffff' : '#cfcdc7', 1.5)
  hit(V.W - 46, cy - 16, 32, 32, 'fpx', () => {
    if (pan) G.closeModal()
    else navBack()
  })
}

const fpCol = () => {
  const w = Math.min(1144, V.W - (V.W >= 1100 ? 240 : 40))
  return [Math.round((V.W - w) / 2), w]
}

function agoMin(a) {
  const m = /(\d+)\s*(m|h|d)/.exec(String(a || ''))
  return !m ? 0 : +m[1] * (m[2] === 'm' ? 1 : m[2] === 'h' ? 60 : 1440)
}

const agoOf = (c) => (c.ts ? ago(c.ts) : c.ago || ''),
  isRt = (c) => (LIVE ? c.kind === 'schedule' : c.g === 0)

/** @type {{ q: string, hits: any[], t: ReturnType<typeof setTimeout> | 0 }} */
const QH = { q: '', hits: [], t: 0 }

function liveHits(q) {
  if (!LIVE || q === QH.q) return
  QH.q = q
  clearTimeout(QH.t)
  QH.t = setTimeout(
    () =>
      LIVE.searchRuns(q).then(
        (j) => {
          if (QH.q === q) {
            QH.hits = j?.results || []
            dirty()
          }
        },
        () => {},
      ),
    250,
  )
}

/** The matches (a list that also carries what was asked for: words, doAct, didYouMean). @returns {any} */
export function searchResults() {
  const q0 = st.q.trim()
  if (!q0) return null
  const [q, doPart] = q0.split(/\s*\|\s*/)
  const toks = q.split(/\s+/).filter(Boolean),
    words = [],
    ins = [],
    f = { is: [], after: null, over: null, limit: 0 }
  toks.forEach((t) => {
    const [inM, isM, afterM, overM, limitM] = [
      /^in:(\w+)$/i,
      /^is:(\w+)$/i,
      /^after:(\d+)([mhd])?$/i,
      /^over:(\d+)$/i,
      /^limit:(\d+)$/i,
    ].map((re) => re.exec(t))
    if (inM) ins.push(inM[1].toLowerCase())
    else if (isM) f.is.push(isM[1].toLowerCase())
    else if (afterM) f.after = +afterM[1] * { m: 1, h: 60, d: 1440 }[(afterM[2] || 'd').toLowerCase()]
    else if (/^after:today$/i.test(t)) f.after = 1440
    else if (overM) f.over = +overM[1]
    else if (limitM) f.limit = +limitM[1]
    else if (!/^(before|sort|do):/i.test(t)) words.push(t.toLowerCase())
  })
  const on = (k) =>
      ins.length ? ins.includes(k) || (ins.includes('relays') && ['routines', 'connectors'].includes(k)) : st.qscope[k],
    res = [],
    ok = (s) => words.every((w) => s.toLowerCase().includes(w))
  const chatOk = (c) =>
    (!f.is.includes('pinned') || c.pin) &&
    (!f.is.includes('routine') || isRt(c)) &&
    (!f.is.includes('chat') || !isRt(c)) &&
    (!f.after || agoMin(agoOf(c)) <= f.after) &&
    (f.over == null || msgsOf(c.id).length > f.over) &&
    (!f.is.includes('busy') || (st.busy && c.id === st.sel))
  if (on('chats'))
    V.convs
      .filter((c) => !isRt(c) && ok(c.title) && chatOk(c))
      .forEach((c) => {
        res.push({ k: 'Chat', ic: 'chat', t: c.title, s: agoOf(c), fn: () => select(c.id), id: c.id })
      })
  if (on('routines') && relaysOn())
    (st.routines || [])
      .filter((r) => ok(`${r.title} ${r.goal}`))
      .forEach((r) => {
        res.push({
          k: 'Relay',
          ic: 'relay',
          t: r.title,
          s: r.goal,
          fn: () => {
            goPage('Relays')
            G.openRelay(r.id)
          },
        })
      })
  if (on('routines'))
    V.convs
      .filter((c) => isRt(c) && ok(c.title) && chatOk(c))
      .forEach((c) => {
        res.push({ k: 'Routine', ic: 'clock', t: c.title, s: agoOf(c), fn: () => select(c.id), id: c.id })
      })
  if (on('pages') || ins.includes('pages'))
    PLACES.filter((p) => (relaysOn() ? !['Routines', 'Connectors'].includes(String(p[0])) : p[0] !== 'Relays'))
      .filter((p) => ok(`${p[0]} ${p[2]}`))
      .forEach((p) => {
        res.push({
          k: 'Page',
          ic: p[1],
          t: p[0],
          s: p[2],
          fn: () => goPage(p[0]),
        })
      })
  if (ins.includes('runs'))
    (st.runs || [])
      .filter((r) => ok(r.title || ''))
      .slice(0, 40)
      .forEach((r) => {
        res.push({ k: 'Run', ic: 'clock', t: r.title, s: r.status || '', fn: () => goPage('Routines') })
      })
  if (on('notifications') && !LIVE)
    DATA.notifications
      .filter((n) => ok(n[0]))
      .forEach((n) => {
        res.push({ k: 'Notification', ic: 'bell', t: n[0], s: n[1], fn: () => goPage('Notifications') })
      })
  if (on('connectors'))
    (LIVE ? cnAll().map((c) => ['', c.name, !!st.inst[c.id]]) : DATA.connectors.concat(DATA.moreConnectors))
      .filter((c) => ok(c[1]))
      .forEach((c) => {
        res.push({
          k: relayWord('App', 'Connector'),
          ic: 'plug',
          t: c[1],
          s: (LIVE ? c[2] : st.conn[c[1]]) ? 'connected' : 'not connected',
          fn: () => goPage('Connectors'),
        })
      })
  if (on('settings'))
    setSchema().forEach((sec) => {
      if (ok(`${sec.title}${sec.cat}`))
        res.push({ k: 'Setting', ic: 'gear', t: sec.title, s: sec.cat.toLowerCase(), fn: () => openSettings(sec.id) })
      sec.rows.forEach((r) => {
        if (r.l && r.t !== 'sub' && ok(`${r.l}${r.d || ''}`))
          res.push({ k: 'Setting', ic: 'gear', t: r.l, s: sec.title, fn: () => openSettings(sec.id) })
      })
    })
  if (on('actions'))
    paletteItems('', 99)
      .filter((i) => i.hint !== 'chat' && ok(i.label))
      .forEach((i) => {
        res.push({
          k: 'Action',
          ic: i.ic,
          t: i.label,
          s: i.hint || '',
          fn: () => {
            st.view = 'chat'
            i.fn()
            dirty()
          },
        })
      })
  if (LIVE && on('chats') && words.length) {
    liveHits(words.join(' '))
    QH.hits.forEach((h) => {
      res.push({
        k: 'Message',
        ic: 'chat',
        t: h.runTitle || 'Chat',
        s: String(h.snippet || '')
          .replace(/s+/g, ' ')
          .slice(0, 90),
        fn: () => select(h.runId),
        id: `${h.runId}:${h.index}`,
      })
    })
  }
  /** @type {any} */
  let out = res
  if (f.limit) out = out.slice(0, f.limit)
  out.words = words // what was asked for, so the results can show where it matched
  if (doPart && /^do:/i.test(doPart.trim())) {
    const act = doPart.trim().slice(3).toLowerCase()
    out.doAct = act
  }
  if (!out.length && words.length) {
    const all = [...PLACES.map((p) => p[0]), ...V.convs.map((c) => c.title)],
      best = all
        .map((t) => [t, words.filter((w) => t.toLowerCase().includes(w[0])).length])
        .filter((x) => x[1] > 0 && x[0].toLowerCase().includes(words[0].slice(0, 2)))
        .slice(0, 3)
        .map((x) => x[0])
    out.didYouMean = best
  }
  return out
}

export function openFirstResult() {
  const r = searchResults()
  if (!r?.[0]) return
  const pickI = Math.min(st.qSel || 0, r.length - 1)
  if (r.doAct === 'archive' || r.doAct === 'delete' || r.doAct === 'pin') {
    r.filter((x) => x.id).forEach((x) => {
      const c = conv(x.id)
      if (!c) return
      if (r.doAct === 'pin') c.pin = !c.pin
      else if (r.doAct === 'archive') c.arch = true
      else {
        const i = V.convs.indexOf(c)
        if (i >= 0 && V.convs.length > 1) V.convs.splice(i, 1)
      }
    })
    V.persist()
    toast(`Done: ${r.doAct} on ${r.length}`)
    dirty()
    return
  }
  if (st.modal?.type === 'search') st.modal = null
  r[pickI].fn()
}

Object.assign(G, { fpChrome, fpClose, fpCol, openSettings, panelShell })
