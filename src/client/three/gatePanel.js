// The setup screen's drawing: the panel inside the splash (or over the app), in the website's design. splashGate.js decides what it shows and what its buttons do.

export const PANEL_CSS = `
/* the setup screen wears the website's design (zod-website input.css): its paper, ink and teal, Inter, a large quiet headline, a solid ink button and teal links;
   light by default, dark when the system is */
#zboot.zsu-on,#zgate{--zp:#f7f7f4;--paper:#f7f7f4;--zi:#26251e;--ink:#26251e;--za:#17748a;--ac:#17748a;--card:#efede6;--line:rgba(38,37,30,.24);--soft:rgba(38,37,30,.08);--mut:rgba(38,37,30,.64);--w-font:Inter,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;--w-mono:"JetBrains Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media (prefers-color-scheme:dark){#zboot.zsu-on,#zgate{--zp:#1b1b1a;--paper:#1b1b1a;--zi:#f1efe9;--ink:#f1efe9;--za:#6cc4d9;--ac:#6cc4d9;--card:#232322;--line:rgba(237,236,236,.24);--soft:rgba(237,236,236,.08);--mut:rgba(241,239,233,.6)}}
#zboot.zsu-on{background:var(--zp);color:var(--zi)}
#zboot.zsu-on .zg,#zboot.zsu-on .zbb,#zboot.zsu-on .zs,#zboot.zsu-on .zn{display:none}
#zboot.zsu-on .zp{background-color:var(--card);left:min(520px,46%)}
#zboot.zsu-on .zm{flex:none;width:min(520px,46%);min-width:0}
@media (max-width:900px){#zboot.zsu-on .zm{width:100%}#zboot.zsu-on .zp{display:none}}
#zsetup{width:100%;max-width:420px;min-width:0;font:400 14px/1.5 var(--w-font,Inter,Arial,sans-serif);color:var(--zi,var(--ink));-webkit-font-smoothing:antialiased}
#zsetup h2{margin:0 0 20px;font:500 30px/1.15 var(--w-font,Inter,Arial,sans-serif);letter-spacing:-.02em}
#zsetup ol{list-style:none;margin:0;padding:0}
#zsetup li{display:grid;grid-template-columns:18px 1fr;gap:2px 8px;margin:0 0 16px}
#zsetup li.wait{opacity:.5}
#zsetup .zk{grid-row:1/3;font-size:12px;line-height:1.7;color:var(--za,var(--ac))}
#zsetup li.wait .zk{color:var(--mut)}
#zsetup li.now .zk{animation:zsup 1.4s ease-in-out infinite}
#zsetup b{font-weight:500;font-size:15px}
#zsetup .zd{color:var(--mut);font-size:13px}
#zsetup .zd:empty{display:none}
#zsetup .zc{display:flex;gap:6px;align-items:center;margin-top:8px}
#zsetup li .zc{grid-column:2;flex-wrap:wrap}
#zsetup li .zc input{min-width:0;flex:1 1 180px}
#zsetup li.opt b::after{content:'optional';margin-left:8px;font:400 11px var(--w-font);color:var(--mut);border:1px solid var(--soft);border-radius:999px;padding:1px 7px;vertical-align:1px}
#zsetup [hidden],#zsetup .zskip[hidden]{display:none}
#zsetup code{flex:1;min-width:0;padding:7px 10px;border-radius:8px;border:1px solid var(--soft);background:var(--card);font:400 12px/1.4 var(--w-mono);word-break:break-all;user-select:all}
#zsetup button,#zsetup input{font:inherit;color:inherit}
#zsetup button{cursor:pointer;height:32px;border:1px solid var(--line);background:transparent;border-radius:8px;padding:0 14px;font-size:13px}
#zsetup button:hover,#zsetup button:focus-visible{border-color:var(--zi)}
#zsetup button.zgo{border-color:var(--zi);background:var(--zi);color:var(--zp)}
#zsetup button.zgo:hover,#zsetup button.zgo:focus-visible{opacity:.86}
#zsetup button:disabled{opacity:.5;cursor:default}
#zsetup input{flex:1;min-width:0;height:32px;box-sizing:border-box;padding:0 10px;border-radius:8px;border:1px solid var(--line);background:transparent;font-size:14px}
#zsetup input:focus{outline:none;border-color:var(--za)}
#zsetup input::placeholder{color:var(--mut)}
#zsetup .zm2{margin:6px 0 0;min-height:1.5em;font-size:13px;color:var(--mut)}
#zsetup .zskip{display:block;width:auto;height:auto;margin:10px 0 0;border:0;padding:0;font-size:14px;text-align:left;white-space:nowrap;color:var(--za,var(--ac));background:none}
#zsetup .zskip:hover,#zsetup .zskip:focus-visible{text-decoration:underline;border:0}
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
    const box = secretInput(doc, 'Password or code', 'Daemon password or pairing code', 'current-password')
    const go = el(doc, 'button', { type: 'button', className: 'zgo', textContent: 'Log in' })
    const send = () => box.value && on.pair(box.value)
    go.onclick = send
    box.onkeydown = (e) => e.key === 'Enter' && send()
    return { row: el(doc, 'div', { className: 'zc' }, box, go), focus: box }
  }
  const one = secretInput(doc, 'New password (12 characters or more)', 'New daemon password', 'new-password')
  const save = el(doc, 'button', { type: 'button', className: 'zgo', textContent: 'Save' })
  const send = () => one.value && on.setPassword(one.value, () => (one.value = ''))
  save.onclick = send
  one.onkeydown = (e) => e.key === 'Enter' && send()
  return { row: el(doc, 'div', { className: 'zc' }, one, save), focus: null } // optional: it does not take the focus from the step that holds the page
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
    const go = el(doc, 'button', { type: 'button', className: 'zgo', textContent: s.action.label })
    go.onclick = () => on[s.action.id]?.(go)
    li.append(el(doc, 'div', { className: 'zc' }, go))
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
  const say = (text) => {
    status.textContent = text
  }
  // a daemon on another computer: its address and the password set there
  const addr = el(doc, 'input', {
    placeholder: 'https://my-computer.example.com',
    autocomplete: 'off',
    spellcheck: false,
  })
  addr.setAttribute('aria-label', 'Address of the daemon')
  const pass = secretInput(doc, 'Daemon password', 'Daemon password', 'current-password')
  const join = el(doc, 'button', { type: 'button', className: 'zgo', textContent: 'Connect' })
  const sendRemote = () =>
    addr.value.trim() && pass.value && on.remote(addr.value.trim(), pass.value, () => (pass.value = ''))
  join.onclick = sendRemote
  pass.onkeydown = (e) => e.key === 'Enter' && sendRemote()
  const remoteForm = el(
    doc,
    'div',
    { hidden: true },
    el(doc, 'div', { className: 'zc' }, addr),
    el(doc, 'div', { className: 'zc' }, pass, join),
  )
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
  const panel = el(doc, 'section', { id: 'zsetup' }, list, remoteLink, remoteForm, status, skip)
  panel.setAttribute('aria-label', 'Set up Zod')
  return {
    panel,
    say,
    said: () => status.textContent,
    show(v) {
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
    },
  }
}
