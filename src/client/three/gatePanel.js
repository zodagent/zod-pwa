// The setup screen's drawing: the panel inside the splash (or over the app), in the website's design. splashGate.js decides what it shows and what its buttons do.

import { modelPicker, providerForm, wallBrowser } from './gateModels.js'

export const PANEL_CSS = `
/* the setup screen wears the website's design (zod-website input.css): its paper, ink and teal, Inter, a large quiet headline, a solid ink button and teal links;
   light by default, dark when the system is */
#zboot.zsu-on:not([data-t]),#zgate:not([data-t]){--zp:#f7f7f4;--paper:#f7f7f4;--zi:#26251e;--ink:#26251e;--za:#17748a;--ac:#17748a;--card:#efede6;--line:rgba(38,37,30,.24);--soft:rgba(38,37,30,.08);--mut:rgba(38,37,30,.64);--label:#26251e;--rowline:rgba(38,37,30,.12);--field:#fff;--fieldline:rgba(38,37,30,.2);--focus:#b58a00;--hint:rgba(38,37,30,.45);--btn:#efede6;--btnline:rgba(38,37,30,.22);--btnhov:#e6e3da;--w-font:Inter,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;--w-mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
/* the app's own colours (saved by the app: paper, ink, accent) when it has them */
#zboot.zsu-on[data-t],#zgate[data-t]{--paper:var(--zp);--ink:var(--zi);--ac:var(--za);--card:color-mix(in srgb,var(--zi) 6%,var(--zp));--line:color-mix(in srgb,var(--zi) 24%,transparent);--soft:color-mix(in srgb,var(--zi) 8%,transparent);--mut:color-mix(in srgb,var(--zi) 60%,transparent);--label:var(--zi);--rowline:color-mix(in srgb,var(--zi) 12%,transparent);--field:color-mix(in srgb,var(--zi) 5%,var(--zp));--fieldline:color-mix(in srgb,var(--zi) 22%,transparent);--focus:var(--za);--hint:color-mix(in srgb,var(--zi) 45%,transparent);--btn:var(--card);--btnline:var(--line);--btnhov:color-mix(in srgb,var(--zi) 10%,var(--zp));--w-font:Inter,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;--w-mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){#zboot.zsu-on:not([data-t]),#zgate:not([data-t]){--zp:#1b1b1a;--paper:#1b1b1a;--zi:#f1efe9;--ink:#f1efe9;--za:#6cc4d9;--ac:#6cc4d9;--card:#232322;--line:rgba(237,236,236,.24);--soft:rgba(237,236,236,.08);--mut:#8c8a84;--label:#e3e1db;--rowline:#2a2a28;--field:#262625;--fieldline:#454543;--focus:#c9a227;--hint:#7d7b75;--btn:#262625;--btnline:#454543;--btnhov:#2d2d2b}}
#zboot.zsu-on[data-look=light]:not([data-t]),#zgate[data-look=light]:not([data-t]){--zp:#f7f7f4;--paper:#f7f7f4;--zi:#26251e;--ink:#26251e;--za:#17748a;--ac:#17748a;--card:#efede6;--line:rgba(38,37,30,.24);--soft:rgba(38,37,30,.08);--mut:rgba(38,37,30,.64);--label:#26251e;--rowline:rgba(38,37,30,.12);--field:#fff;--fieldline:rgba(38,37,30,.2);--focus:#b58a00;--hint:rgba(38,37,30,.45);--btn:#efede6;--btnline:rgba(38,37,30,.22);--btnhov:#e6e3da;--w-font:Inter,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;--w-mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
#zboot.zsu-on[data-look=dark]:not([data-t]),#zgate[data-look=dark]:not([data-t]){--zp:#1b1b1a;--paper:#1b1b1a;--zi:#f1efe9;--ink:#f1efe9;--za:#6cc4d9;--ac:#6cc4d9;--card:#232322;--line:rgba(237,236,236,.24);--soft:rgba(237,236,236,.08);--mut:#8c8a84;--label:#e3e1db;--rowline:#2a2a28;--field:#262625;--fieldline:#454543;--focus:#c9a227;--hint:#7d7b75;--btn:#262625;--btnline:#454543;--btnhov:#2d2d2b}
#zboot.zsu-on{background:var(--zp);color:var(--zi)}
#zboot.zsu-on #zsetup h2{display:none}
/* one page: the splash's own pieces stay (the greeting, the loading bar, its status line, the wallpaper's name) and the setup rows sit among them */
#zboot.zsu-on .zl{order:0}#zboot.zsu-on .zg{order:1;margin-bottom:14px}#zboot.zsu-on #zsetup{order:2;margin-bottom:6px}#zboot.zsu-on .zbb{order:3}#zboot.zsu-on .zs{order:4}#zboot.zsu-on .zn{order:5}
#zboot.zsu-on #zsetup .zm2{display:none}
#zboot.zsu-on .zp{background-color:var(--card);left:min(520px,46%)}
#zboot.zsu-on .zm{flex:none;width:min(520px,46%);min-width:0}
/* a small window: the left side scrolls, its bar on the extreme left edge in the primary colour (as the sidebar's), and the wallpaper stays where it is */
#zboot.zsu-on .zm{height:100%;overflow-y:auto;overflow-x:hidden;direction:rtl;align-items:flex-end;justify-content:safe center;scrollbar-width:thin;scrollbar-color:var(--za) transparent}
#zboot.zsu-on .zm>*{direction:ltr;text-align:left;align-self:flex-end;flex-shrink:0}
#zboot.zsu-on .zm::-webkit-scrollbar{width:5px}
#zboot.zsu-on .zm::-webkit-scrollbar-track{background:transparent}
#zboot.zsu-on .zm::-webkit-scrollbar-thumb{background:var(--za);border-radius:4px}
@media (max-width:900px){#zboot.zsu-on .zm{width:100%}#zboot.zsu-on .zp{display:none}}
#zsetup{width:100%;max-width:460px;min-width:0;font:400 14px/1.5 var(--w-font,Inter,Arial,sans-serif);color:var(--label);-webkit-font-smoothing:antialiased}
/* the rows are Settings' rows: the label, its quiet description under it, a hairline between rows, the control on the right or across the row, fields and buttons of its size and colours */
#zsetup h2{margin:0 0 22px;font:500 34px/1.1 var(--w-font,Inter,Arial,sans-serif);letter-spacing:-.02em;color:var(--label)}
#zsetup ol{list-style:none;margin:0;padding:0}
#zsetup li{display:grid;grid-template-columns:1fr auto;column-gap:14px;align-items:start;margin:0 0 18px}
#zsetup li.wait{opacity:.5}
#zsetup .zk{grid-column:2;grid-row:1;font-size:12.5px;font-weight:600;line-height:22px;color:var(--za,var(--ac));text-align:right;min-width:18px}
#zsetup li.wait .zk{color:var(--mut)}
#zsetup li.now .zk{animation:zsup 1.4s ease-in-out infinite}
#zsetup li>span:nth-child(2){grid-column:1;grid-row:1}
#zsetup b{font-weight:600;font-size:14px;color:var(--label)}
#zsetup .zd{grid-column:1;grid-row:2;color:var(--hint,var(--mut));font-size:12.5px;line-height:18px}
#zsetup .zd:empty{display:none}
#zsetup .zc{grid-column:1/-1;display:flex;gap:16px;align-items:baseline;margin-top:8px;flex-wrap:wrap}
#zsetup [hidden],#zsetup .zskip[hidden]{display:none}
#zsetup code{flex:1 1 220px;min-width:0;padding:0;border:0;background:none;font:400 13px/1.5 var(--w-mono);word-break:break-all;user-select:all;color:var(--label)}
#zsetup button,#zsetup input{font:inherit;color:inherit}
/* buttons are words, the way the app's own questions draw their answers: quiet text, the accent when it is the one to press, white and underlined under the pointer or the keyboard */
#zsetup button{cursor:pointer;height:auto;border:0;background:none;border-radius:0;padding:2px 0;font-size:14px;font-weight:400;color:var(--za,var(--ac))}
#zsetup button:hover,#zsetup button:focus-visible{text-decoration:underline;outline:none}
#zsetup button:disabled{opacity:.5;cursor:default;text-decoration:none}
/* an input is a line to type on: its words in the row's ink, the hint in the muted one, a hairline under it, the accent under it while it has the keys */
#zsetup input{flex:1 1 180px;min-width:0;height:30px;box-sizing:border-box;padding:0;border:0;border-bottom:1px solid var(--rowline);border-radius:0;background:none;font-size:13px;color:var(--label)}
#zsetup input:focus{outline:none;border-bottom-color:var(--za,var(--ac))}
#zsetup input::placeholder{color:var(--hint)}
#zsetup li.opt b::after{content:' · optional';font:400 12.5px var(--w-font);color:var(--mut)}
#zsetup .zm2{margin:12px 0 0;min-height:1.5em;font-size:12.5px;color:var(--mut)}
#zsetup .zblock{grid-column:1/-1;margin-top:10px}
#zsetup .zblock>.zc{margin-top:0}
#zsetup .zcol{flex-direction:column;align-items:stretch;gap:10px}
#zsetup .zcol input,#zsetup .zcol button{flex:0 0 auto}
#zsetup .zcol button[type=submit]{align-self:flex-start}
#zsetup .zthumbs{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}#zsetup .zthumbb{padding:0;border:0;background:none;line-height:0;border-radius:8px;overflow:hidden;aspect-ratio:16/10}#zsetup .zthumbb:hover{outline:2px solid var(--za,var(--ac))}#zsetup .zthumb{width:100%;height:100%;object-fit:cover;display:block}
#zsetup .zsw{grid-column:1/-1;display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}#zsetup .zswb{display:flex;flex-direction:column;gap:6px;align-items:flex-start;min-width:96px;padding:8px 10px;border:1px solid var(--rowline);border-radius:10px;font-size:12.5px}#zsetup .zswb.on{border-color:var(--za,var(--ac))}#zsetup .zswb span{color:inherit}#zsetup .zswb i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px}
#zsetup .zgo{display:block;margin:14px 0 0;padding:0;font-size:15px;font-weight:500}
#zsetup .zlist{display:flex;flex-direction:column;align-items:flex-start;gap:2px;margin-top:6px}
#zsetup .zlist button{color:var(--label);font-size:13px;text-align:left}
#zsetup .zfoot{margin:14px 0 0;font-size:11.5px;color:var(--hint)}
#zsetup .zfoot:empty{display:none}
#zsetup .zskip{display:block;width:auto;margin:6px 0 0;padding:0;font-size:14px;text-align:left;white-space:nowrap;color:var(--za,var(--ac))}
#zgate{position:fixed;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;overflow:auto;background:var(--paper);color:var(--ink);font:400 15px/1.4 var(--w-font)}
@keyframes zsup{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){#zsetup li.now .zk{animation:none}}
`

const SYMBOL = { done: '✓', now: '●', wait: '○' }

/** @returns {any} */
export const el = (doc, tag, props = {}, ...kids) => {
  const n = Object.assign(doc.createElement(tag), props)
  n.append(...kids)
  return n
}

/** A command in a box with a Copy button next to it. */
function commandRow(win, cmd) {
  const doc = win.document
  const copy = el(doc, 'button', { type: 'button', textContent: 'Copy' })
  copy.onclick = async () => {
    try {
      await win.navigator.clipboard.writeText(cmd)
      copy.textContent = 'Copied'
    } catch {
      copy.textContent = 'Select and copy'
    }
  }
  return el(doc, 'div', { className: 'zc' }, el(doc, 'code', { textContent: cmd }), copy)
}

/** A password box (the characters are never shown) with the label a screen reader reads. */
function secretInput(doc, placeholder, label, autocomplete) {
  const i = el(doc, 'input', { type: 'password', placeholder, autocomplete, spellcheck: false })
  i.setAttribute('aria-label', label)
  return i
}

/** The input a step shows: the login box, or the one that sets a password. */
function fieldRow(win, kind, on) {
  const doc = win.document
  if (kind === 'login') {
    const box = secretInput(
      doc,
      'Password or pairing code, then Enter',
      'Daemon password or pairing code',
      'current-password',
    )
    const go = el(doc, 'button', { type: 'submit', textContent: 'Log in ↵' })
    const form = el(doc, 'form', { className: 'zc', noValidate: true }, box, go)
    form.onsubmit = (e) => {
      e.preventDefault()
      if (box.value) on.pair(box.value)
    }
    return { row: form, focus: box }
  }
  if (kind === 'key') {
    const key = secretInput(doc, 'Paste the key, then Enter', 'Model key', 'off')
    const go = el(doc, 'button', { type: 'submit', textContent: 'Connect ↵' })
    const form = el(doc, 'form', { className: 'zc', noValidate: true }, key, go)
    form.onsubmit = (e) => {
      e.preventDefault()
      if (key.value.trim()) on.saveKey(key.value.trim(), () => (key.value = ''))
    }
    return { row: form, focus: null }
  }
  const one = secretInput(doc, 'New password, 12 characters or more, then Enter', 'New daemon password', 'new-password')
  const save = el(doc, 'button', { type: 'submit', textContent: 'Save ↵' })
  const form = el(doc, 'form', { className: 'zc', noValidate: true }, one, save)
  form.onsubmit = (e) => {
    e.preventDefault()
    if (one.value) on.setPassword(one.value, () => (one.value = ''))
  }
  return { row: form, focus: null } // optional: it does not take the focus from the step that holds the page
}

const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏']
const EACH = 340 // ms between one row and the next
const CHECK = 280 // ms a row is "being checked"

/** Each row shows a spinner until its turn (one after the other), then its result. `until` (ms) per row; Infinity keeps it spinning. Where motion is reduced nothing spins. */
function reveal(win, rows, forever = false) {
  if (win.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return 0
  rows.forEach((li, i) => {
    const mark = li.querySelector('.zk')
    if (!mark) return
    const final = mark.textContent || ''
    let n = i
    mark.textContent = SPIN[n % SPIN.length]
    const spin = win.setInterval(() => {
      if (!li.isConnected) return win.clearInterval(spin)
      mark.textContent = SPIN[++n % SPIN.length]
    }, 70)
    if (!forever)
      win.setTimeout(
        () => {
          win.clearInterval(spin)
          if (li.isConnected) mark.textContent = final
        },
        i * EACH + CHECK,
      )
  })
  return forever ? 0 : rows.length * EACH + CHECK
}

const dot = (doc, color) => {
  const d = el(doc, 'i', {})
  d.style.background = color
  return d
}

/** A line to type a colour on ("teal", "#7a5cff"): the theme is made from it. */
function colourLine(win, on) {
  const doc = win.document
  const one = el(doc, 'input', {
    placeholder: 'A colour of your own, a name or #7a5cff, then Enter',
    autocomplete: 'off',
    spellcheck: false,
  })
  one.setAttribute('aria-label', 'A colour for the theme')
  const form = el(doc, 'form', { className: 'zc', noValidate: true }, one)
  form.onsubmit = (e) => {
    e.preventDefault()
    if (one.value.trim()) on.colour(one.value.trim(), () => (one.value = ''))
  }
  const wall = el(doc, 'button', { type: 'button', textContent: 'From the wallpaper', onclick: () => on.fromWall() })
  const tries = el(
    doc,
    'div',
    { className: 'zc' },
    ...['teal', 'orange', 'violet', 'rose', 'mint', 'amber', 'slate'].map((w) =>
      el(doc, 'button', { type: 'button', textContent: w, onclick: () => on.colour(w, () => {}) }),
    ),
  )
  return el(doc, 'div', { className: 'zblock' }, form, el(doc, 'div', { className: 'zc' }, wall), tries)
}

/** The look's rows: the words of a choice, and the wallpaper's browser. */
function addChoices(win, li, s, on) {
  const doc = win.document
  if (s.browse) {
    const w = wallBrowser(win, on)
    const last = li.lastElementChild
    if (last?.classList.contains('zc')) last.append(w.toggle)
    else li.append(el(doc, 'div', { className: 'zc' }, w.toggle))
    li.append(w.box)
  }
  if (s.choices) {
    const row = el(doc, 'div', { className: 'zsw' })
    for (const c of s.choices) {
      const b = el(doc, 'button', { type: 'button', title: c.label, className: c.on ? 'zswb on' : 'zswb' })
      b.style.background = c.bg
      b.style.color = c.fg
      b.append(el(doc, 'span', { textContent: c.label }), el(doc, 'span', {}, ...c.dots.map((d) => dot(doc, d))))
      b.onclick = () => on.theme(c.id)
      row.append(b)
    }
    li.append(row)
  }
  if (s.colour) li.append(colourLine(win, on))
}

function stepItem(win, s, on) {
  const doc = win.document
  const li = el(
    doc,
    'li',
    { className: `${s.state}${s.optional ? ' opt' : ''}` },
    el(doc, 'span', { className: 'zk', textContent: SYMBOL[s.state] }),
    el(doc, 'span', {}, el(doc, 'b', { textContent: s.title })),
    el(doc, 'span', { className: 'zd', textContent: s.detail }),
  )
  let focus = null
  if (s.field) {
    const f = fieldRow(win, s.field, on)
    li.append(f.row)
    focus = f.focus
  }
  if (s.action) {
    const go = el(doc, 'button', { type: 'button', textContent: s.action.label })
    go.onclick = () => on[s.action.id]?.(go)
    li.append(el(doc, 'div', { className: 'zc' }, go))
  }
  addChoices(win, li, s, on)
  if (s.provider) li.append(providerForm(win, on))
  if (s.pick) {
    const p = modelPicker(win, s.pick, on, !!s.openPick)
    const row = el(doc, 'div', { className: 'zc' }, p.toggle)
    li.append(row, p.box)
  }
  if (s.skip) {
    const later = el(doc, 'button', { type: 'button', textContent: 'Later' })
    later.onclick = () => on.skip(s.skip)
    const last = li.lastElementChild
    if (last?.classList.contains('zc')) last.append(later)
    else li.append(el(doc, 'div', { className: 'zc' }, later))
  }
  if (s.cmd) li.append(commandRow(win, s.cmd))
  if (s.alt) li.append(commandRow(win, s.alt))
  return { li, focus }
}

/** The panel: the steps, the way to a daemon on another computer, a status line and the way past the extension. `on` says what the buttons do. */
export function buildPanel(win, on) {
  const doc = win.document
  const list = el(doc, 'div')
  const status = el(doc, 'p', { className: 'zm2' })
  status.setAttribute('aria-live', 'polite')
  const mirror = { el: null, was: '' } // in the splash, what the panel says is the splash's own status line
  const say = (text) => {
    status.textContent = text
    if (mirror.el) mirror.el.textContent = text || mirror.was
  }
  // a daemon on another computer: its address and the password set there
  const addr = el(doc, 'input', {
    placeholder: 'Address of the daemon, https://my-computer.example.com',
    autocomplete: 'off',
    spellcheck: false,
  })
  addr.setAttribute('aria-label', 'Address of the daemon')
  const pass = secretInput(doc, 'Its password, then Enter', 'Daemon password', 'current-password')
  const join = el(doc, 'button', { type: 'submit', textContent: 'Connect ↵' })
  const remoteForm = el(
    doc,
    'form',
    { hidden: true, noValidate: true },
    el(doc, 'div', { className: 'zc' }, addr),
    el(doc, 'div', { className: 'zc' }, pass, join),
  )
  remoteForm.onsubmit = (e) => {
    e.preventDefault()
    if (addr.value.trim() && pass.value) on.remote(addr.value.trim(), pass.value, () => (pass.value = ''))
  }
  const remoteLink = el(doc, 'button', {
    type: 'button',
    className: 'zskip',
    textContent: 'The daemon is on another computer',
    hidden: true,
    onclick: () => {
      remoteForm.hidden = !remoteForm.hidden
      if (!remoteForm.hidden) addr.focus()
    },
  })
  const skip = el(doc, 'button', {
    type: 'button',
    className: 'zskip',
    textContent: 'Continue without the extension',
    hidden: true,
    onclick: on.skipExt,
  })
  const go = el(doc, 'button', {
    type: 'button',
    className: 'zgo',
    hidden: true,
    textContent: 'Click here to continue to the app ↵',
  })
  const foot = el(doc, 'p', { className: 'zfoot' }) // the versions: this page, and the daemon
  const panel = el(doc, 'section', { id: 'zsetup' }, list, remoteLink, remoteForm, status, skip, go, foot)
  panel.setAttribute('aria-label', 'Set up Zod')
  return {
    panel,
    say,
    footer: (text) => {
      foot.textContent = text
    },
    mirror: (el) => {
      mirror.el = el
      mirror.was = el?.textContent || ''
    },
    said: () => status.textContent,
    /** Every check is shown: the way into the app, a button (and Enter). */
    offerGo(fn) {
      go.hidden = false
      go.onclick = fn
    },
    /** `animate`: the rows come one by one, each a spinner for a moment, then what it found. Returns how long that takes (ms). */
    show(v, animate = false) {
      let focus = null
      const items = v.steps.map((s) => stepItem(win, s, on))
      for (const it of items) focus ||= it.focus
      list.replaceChildren(
        el(doc, 'h2', { textContent: v.headline }),
        ...(v.note ? [el(doc, 'p', { className: 'zd', textContent: v.note })] : []),
        el(doc, 'ol', {}, ...items.map((it) => it.li)),
      )
      skip.hidden = !v.canSkipExt
      remoteLink.hidden = !v.canRemote
      if (!v.canRemote) remoteForm.hidden = true
      focus?.focus()
      return v.phase === 'checking'
        ? reveal(win, list.querySelectorAll('li'), true)
        : animate
          ? reveal(win, list.querySelectorAll('li'))
          : 0
    },
  }
}
