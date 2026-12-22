// The folder and the model are chosen in the chat, as answers: where I work (the ones used before, and this computer browsed a folder at a time,
// with a way to search it) and which model thinks (what the provider offers, searched). Each choice is a step Zod reports.

import { dirty, projAdd, projUse, st } from './appState.js'
import { LIVE } from './chatActions.js'
import { plain } from './chatAsk.js'
import { headline, hintLine, listLines } from './chatMin.js'
import { note } from './chatSay.js'
import { folderLabel } from './composerPicks.js'
import { installHint } from './daemonNeeded.js'
import { shortModel } from './hitRegions.js'
import { inlineField } from './inlineField.js'
import { modelChoices } from './modelList.js'
import { G, V } from './shared.js'

const base = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || String(p)
const tidy = (p, home) => (home && String(p).startsWith(home) ? `~${String(p).slice(home.length)}` : String(p))

/* ---------- the folder ---------- */
const F = { data: null, loading: false, q: '', failed: false, pick: null }

function look(path) {
  F.loading = true
  dirty()
  LIVE?.browseFolders(path).then(
    (j) => {
      F.loading = false
      F.failed = !j?.ok
      if (j?.ok) F.data = j
      else if (F.data || !/daemon/i.test(j?.error || '')) note('danger', j?.error || 'I could not read that folder.')
      dirty()
    },
    () => {
      F.loading = false
      F.failed = true
      note('danger', 'I could not reach my server to read folders.')
      dirty()
    },
  )
}

/** Open the folder browser to choose a folder for something else (a backup): `fn(path, home)` gets the one chosen. */
function browseFor(label, fn) {
  Object.assign(F, { pick: { label, fn }, data: null, failed: false, q: '' })
  look('')
  G.chatPanel('folder')
}
G.browseFor = browseFor

/** The path as clickable parts: each part goes to the folder up to it. */
function crumbs(path) {
  const sep = path.includes('\\') && !path.includes('/') ? '\\' : '/'
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.map((name, i) => ({
    name,
    to: (sep === '/' ? '/' : '') + parts.slice(0, i + 1).join(sep) + (i === 0 && sep === '\\' ? sep : ''),
  }))
}

function use(p) {
  projUse(p)
  V.persist()
  note('success', `I will work in ${p.name} (${p.folder}).`)
  dirty()
}

function folder(_b, X, c, width) {
  if (!F.data && !F.loading && !F.failed) look('')
  return plain(X, c, width, (x, y, w) => {
    const j = F.data,
      join = (n) => `${j.path.replace(/\/$/, '')}/${n}`,
      here = j ? base(j.path) : '',
      dirs = j ? (j.dirs || []).filter((d) => !F.q || d.toLowerCase().includes(F.q.toLowerCase())) : [],
      has = st.proj || st.settings.workFolder
    const pick = F.pick
    let yy =
      y +
      headline(
        x,
        y,
        w,
        pick ? `Choose a folder for ${pick.label}` : has ? `Working in ${folderLabel()}` : 'Working in no folder',
        pick || has ? '#3fb97a' : '#55534e',
      )
    yy += hintLine(
      x,
      yy,
      w,
      [
        {
          label: pick
            ? 'Open a folder to look inside it, then use the one you want.'
            : 'I can read and change files only inside this folder.',
          dim: true,
        },
      ],
      'fpi',
    )
    if (pick)
      yy += hintLine(
        x,
        yy,
        w,
        [
          {
            label: 'Cancel',
            fn: () => {
              F.pick = null
              dirty()
            },
          },
        ],
        'fpx',
      )
    if (has && !pick)
      yy += hintLine(
        x,
        yy,
        w,
        [
          {
            label: 'Use no folder',
            fn: () => {
              projUse(null)
              st.settings.workFolder = ''
              V.persist()
              note('success', 'I am working with no folder now.')
              dirty()
            },
          },
        ],
        'fpn',
      )
    yy += 6
    if (st.projects.length && !pick)
      yy += listLines(
        x,
        yy,
        w,
        'USED BEFORE',
        st.projects.slice(0, 8).map((p) => ({
          mark: '●',
          markColor: p.id === st.proj ? '#3fb97a' : '#55534e',
          text: p.name,
          sub: tidy(p.folder, j?.home),
          action: { label: p.id === st.proj ? 'In use' : 'Use it', on: p.id === st.proj, fn: () => use(p) },
        })),
        'fpp',
      )
    yy += hintLine(x, yy, w, [{ label: 'BROWSE THIS COMPUTER', dim: true }], 'fph') - 6
    if (!j) {
      yy += hintLine(
        x,
        yy,
        w,
        [
          {
            label: F.loading
              ? 'Reading folders…'
              : LIVE
                ? 'I could not read the folders here.'
                : 'Folders need the Zod app running.',
            dim: true,
          },
          ...(F.loading ? [] : installHint('Browsing folders')),
          ...(F.failed && !F.loading ? [{ label: 'Try again', fn: () => look('') }] : []),
        ],
        'fpe',
      )
      return yy - y
    }
    yy += hintLine(
      x,
      yy,
      w,
      [
        { label: '/', fn: () => look('/') },
        ...crumbs(j.path).map((c) => ({ label: `${c.name} ›`, fn: () => look(c.to) })),
      ],
      'fpc',
    )
    yy += hintLine(
      x,
      yy,
      w,
      [
        {
          label: `Use ${here}`,
          on: true,
          fn: () => {
            if (!pick) return projAdd(j.path)
            F.pick = null
            pick.fn(j.path, j.home)
          },
        },
        { label: '~ Home', fn: () => look('') },
        ...(j.parent ? [{ label: '↑ Parent', fn: () => look(j.parent) }] : []),
        { label: F.q ? `${dirs.length} folders with “${F.q}”` : `${(j.dirs || []).length} folders here`, dim: true },
      ],
      'fpb',
    )
    // the folders filter as you type, on this line
    yy += inlineField(x, yy, w, F, 'q', 'fpq', { placeholder: 'Type to find a folder here' })
    if (dirs.length)
      yy += hintLine(
        x,
        yy,
        w,
        dirs.slice(0, 40).map((n) => ({
          label: n,
          fn: () => {
            F.q = ''
            look(join(n))
          },
        })),
        'fpd',
      )
    if (dirs.length > 40)
      yy += hintLine(
        x,
        yy,
        w,
        [{ label: `and ${dirs.length - 40} more: search to narrow them down.`, dim: true }],
        'fpm',
      )
    return yy - y
  })
}

/* ---------- the model ---------- */
const M = { q: '' }

function model(_b, X, c, width) {
  return plain(X, c, width, (x, y, w) => {
    const all = modelChoices(),
      cur = st.settings.llmModel || st.model,
      q = M.q.toLowerCase(),
      list = (q ? all.filter((m) => String(m).toLowerCase().includes(q)) : all).slice(0, q ? 30 : 12),
      unlinked = LIVE && !st.linked,
      pick = (m) => () => {
        st.settings.llmModel = m
        st.model = m
        V.persist()
        note('success', `I will think with ${shortModel(m)}.`)
        dirty()
      }
    let yy =
      y +
      headline(
        x,
        y,
        w,
        `Thinking with ${unlinked ? 'no model linked' : shortModel(cur || '')}`,
        unlinked ? '#e5534b' : '#3fb97a',
      )
    yy += hintLine(
      x,
      yy,
      w,
      [
        {
          label: all.length
            ? `${all.length} models are on offer from your provider`
            : 'I can list models once a provider is linked',
          dim: true,
        },
        { label: 'Provider and key', fn: () => G.chatPanel('settings', 'provider') },
      ],
      'mpa',
    )
    // the models filter as you type, on this line
    if (all.length) yy += inlineField(x, yy, w, M, 'q', 'mpq', { placeholder: 'Type to find a model' })
    yy += 6
    if (all.length)
      yy += listLines(
        x,
        yy,
        w,
        q ? `MODELS WITH “${M.q.toUpperCase()}”` : 'MODELS (FREE ONES FIRST)',
        list.map((m) => ({
          mark: '●',
          markColor: m === cur ? '#3fb97a' : '#55534e',
          text: shortModel(m),
          sub: String(m).replace(/^~/, ''),
          action: { label: m === cur ? 'In use' : 'Use it', on: m === cur, fn: pick(m) },
        })),
        'mpm',
      )
    if (all.length > list.length)
      yy += hintLine(x, yy, w, [{ label: 'Search to narrow it down to the one you want.', dim: true }], 'mpn')
    return yy - y
  })
}

G.viewBlocks['zod-folder'] = folder
G.viewBlocks['zod-model'] = model
G.refreshFolder = () => look('')
