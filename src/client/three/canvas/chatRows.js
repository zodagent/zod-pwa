// Settings rows as questions in Zod's voice (the answers are pills), and what Zod says back when one is changed.

import { dirty, st } from './appState.js'
import { ask, plain } from './chatAsk.js'
import { note, say } from './chatSay.js'
import { G, V } from './shared.js'

/** What a changed control says back: which setting, what it is now, and what that means. */
function confirm(r, v) {
  const val = typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v)
  say(
    `${r.l} is now ${val}. Saved.`,
    `set:${r.l}`,
    false, // the answer appears below the question: the view stays where it is
    'success',
  )
}

const SECRET = /key|token|secret|password/i

/** The text being typed on a setting's own line (one for each setting): Enter hands it to `take`, then the line is empty again. */
const DRAFTS = new Map()
function draft(r, take) {
  let d = DRAFTS.get(r.l)
  if (!d) {
    d = { v: '' }
    Object.defineProperty(d, 'onEnter', {
      value() {
        const t = String(d.v).trim()
        if (!d.keep) d.v = '' // (a row that shows what it holds keeps it on its line)
        st.kb = null
        if (t) d.take(t)
        dirty()
      },
      enumerable: false,
    })
    DRAFTS.set(r.l, d)
  }
  d.take = take
  return d
}

/** What a search of a long list found, as the choices to pick from. */
function found(r, opts, now, q) {
  const w = q.trim().toLowerCase(),
    hits = /^all$/.test(w) ? opts : opts.filter((o) => o.toLowerCase().includes(w))
  if (!hits.length) return note('info', `Nothing in ${r.l.toLowerCase()} matches "${q.trim()}". Try another word.`)
  G.chatMenu(
    choices(r, hits.slice(0, 40), now),
    `${hits.length} match "${q.trim()}"${hits.length > 40 ? ' (the first 40 are shown: add a word to narrow it)' : ''}. Press one.`,
  )
}

/** The choices of a long list, as the items of a menu message. */
const choices = (r, opts, now) =>
  opts.map((o) => ({ label: o, on: o === now, quiet: true, dots: r.swatch?.(o)?.dots, fn: () => r.set(o) }))

/** A row of Settings, as a question in Zod's voice with its answers under it (see chatAsk.js). */
function toItem(r, key, idx) {
  const id = `se${key}${idx}`,
    base = { id, title: r.l, hint: r.d, boxed: true },
    on = (v) => String(r.get?.()) === String(v)
  if (r.t === 'sub') return { head: r.l }
  if (r.t === 'info') return r.value ? { ...base, value: r.value, valueColor: r.valueColor } : base
  if (r.t === 'toggle')
    return {
      ...base,
      value: r.get() ? 'On' : 'Off',
      valueColor: r.get() ? '#4ec27a' : '#8c8a84',
      chips: [
        { label: 'On', on: !!r.get(), fn: () => r.set(true) },
        { label: 'Off', on: !r.get(), fn: () => r.set(false) },
      ],
    }
  if (r.t === 'seg') {
    const look = { dark: ['#1f1f1e'], light: ['#f4f2ec'], auto: ['#1f1f1e', '#f4f2ec'] } // the look of each, as little dots
    return {
      ...base,
      value: (r.opts.find(([v]) => on(v)) || [])[1],
      chips: r.opts.map(([v, label]) => ({
        label,
        on: on(v),
        dots: r.l === 'Appearance' ? look[v] : undefined,
        fn: () => r.set(v),
      })),
    }
  }
  if (r.t === 'button') return { ...base, chips: [{ label: r.label, fn: r.fn }] }
  if (r.t === 'input') {
    const v = String(st.settings[r.key] || ''),
      secret = r.secret || SECRET.test(r.key || ''),
      // a row may show an effective value even when the stored key is empty (the API address defaults to the provider's)
      shown = r.get ? String(r.get() ?? '') : v
    // a row with its own `apply` takes what is typed and does something with it (a pairing code): nothing is stored as a setting
    const apply = r.apply
      ? (t) => r.apply(t)
      : (t) => {
          st.settings[r.key] = t
          V.persist()
          confirm(r, secret ? 'saved' : t)
        }
    const d = draft(r, apply)
    d.keep = !!r.prefill
    // a plain text field opens with what it currently holds (or its row's effective default), so the box is visibly a field with a value
    if (!d.inited && !r.prefill && !r.apply && !secret) {
      d.inited = true
      d.v = v || (r.initial ? String(r.initial() ?? '') : '')
    }
    // a row that can show what it holds (a key, a token): the stored text is put on its line once, as dots, and the eye shows it (`prefill` returns it, or a promise of it)
    if (r.prefill && !d.loaded) {
      d.loaded = true
      void Promise.resolve(r.prefill())
        .then((t) => {
          if (t && !d.v) {
            d.v = t
            dirty()
          }
        })
        .catch(() => {})
    }
    return {
      ...base,
      value: r.apply && !r.prefill ? '' : secret ? (v || st.keySaved || d.v ? 'Saved' : 'Not set') : shown || 'Not set',
      valueColor: (secret ? v || st.keySaved : shown) ? '#4ec27a' : '#d99a1f',
      // typed on the row itself (a key as dots); Enter saves it
      field: {
        obj: d,
        key: 'v',
        secret,
        mx: 10, // settings fields sit 10 px in from the label column
        placeholder: r.ph || (secret ? 'Paste the new key, then Enter' : `New ${r.l.toLowerCase()}, then Enter`),
      },
    }
  }
  if (r.t === 'select') {
    const opts = (r.opts || []).map(String),
      now = String(r.get()),
      MAX = 7
    // what is being typed in the search box: the matches show under it at once, as you type
    const typed = String(DRAFTS.get(r.l)?.v || '').trim(),
      live = typed ? opts.filter((o) => o.toLowerCase().includes(typed.toLowerCase())).slice(0, MAX) : null,
      liveChips = (live || []).map((o) => ({ label: o, on: o === now, fn: () => r.set(o) }))
    if (r.custom && r.key && opts.length > 14)
      return {
        ...base,
        value: now,
        hint: `${r.d ? `${r.d} ` : ''}${opts.length} are on offer.`,
        // typed on the row: Enter looks the word up in the list; "Use this name" takes what is typed as the name
        field: {
          obj: draft(r, (q) => found(r, opts, now, q)),
          key: 'v',
          mx: 10,
          placeholder: `${now ? `${now} · ` : ''}type to search ${opts.length} ${r.noun || 'models'}`,
        },
        chips: typed
          ? [
              ...liveChips,
              ...(live.length ? [] : [{ label: `No match for “${typed}”`, quiet: true }]),
              { label: `Use “${typed}” as the name`, on: !live.length, fn: () => r.set(typed) },
            ]
          : [],
      }
    const dots = (o) => r.swatch?.(o)?.dots,
      list = opts.length <= MAX + 1 ? opts : opts.slice(0, MAX),
      c = list.map((o) => ({ label: o, on: o === now, dots: dots(o), fn: () => r.set(o) }))
    if (opts.length > list.length) {
      c.push({
        label: 'Show all',
        fn: () => G.chatMenu(choices(r, opts, now), `Here is everything for **${r.l}**. Press one.`),
      })
    }
    return {
      ...base,
      value: now,
      chips: typed && opts.length > list.length ? liveChips : c,
      ...(opts.length > list.length
        ? {
            field: {
              obj: draft(r, (q) => found(r, opts, now, q)),
              key: 'v',
              placeholder: `Type to search all ${opts.length}`,
            },
          }
        : {}),
    }
  }
  return null
}

/** A list of Settings rows in one block: questions with answers under them. */
export function rowsCard(X, c, width, rows0, key, big) {
  const rows = rows0.map((r) =>
    r.set
      ? {
          ...r,
          set: (...a) => {
            r.set(...a)
            return confirm(r, a[0])
          },
        }
      : r,
  )
  return plain(X, c, width, (x, y, w) =>
    ask(
      x,
      y,
      w,
      [...(big ? [big] : []), ...rows.map((r, i) => (r.show && !r.show() ? null : toItem(r, key, i))).filter(Boolean)],
      `se${key}`,
    ),
  )
}
