// The Zod Browser extension's in-page code (extension/chrome/page.js, a plain script that defines pageSnapshot, pageFind, pageClick, pageHover, pageType, pageFill, pageSelect, pagePress, pageScroll, pageWaitFor and globalThis.__zod),
// run in a real Chrome on a real form page: what the agent reads and does through browser_snapshot, browser_click, browser_type and the rest.
// (Loading the extension itself needs a Chromium that allows --load-extension; the commands it runs are these functions.)
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const SRC = ['page.js', 'page-keys.js']
  .map((f) => readFileSync(join(import.meta.dir, '../../extension/chrome', f), 'utf8'))
  .join('\n')
const PAGE = `<!doctype html><title>Shop</title><body style="margin:0"><h1>Order form</h1>
<form id="f" onsubmit="event.preventDefault(); document.getElementById('out').textContent = 'sent:' + name.value + '|' + size.value + '|' + (agree.checked ? 'yes' : 'no')">
<label>Name <input id="name" name="name" placeholder="Your name"></label>
<select id="size" name="size"><option value="s">Small</option><option value="m">Medium</option><option value="l">Large</option></select>
<label><input type="checkbox" id="agree"> I agree</label>
<button id="go" type="submit">Place order</button></form>
<a id="more" href="#next">See more</a><div id="out"></div><div id="keys"></div>
<div style="height:3000px">tall</div><button id="far" style="position:absolute;top:2500px">Far away</button>
<script>addEventListener('keydown', e => { document.getElementById('keys').textContent += e.key + ',' })</script></body>`
let server, browser, page

describe.skipIf(!existsSync(CHROME))("the extension's page commands, in a real page", () => {
  beforeAll(async () => {
    server = Bun.serve({ port: 0, fetch: () => new Response(PAGE, { headers: { 'content-type': 'text/html' } }) })
    const { chromium } = await import('playwright')
    browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu'] })
    page = await browser.newPage({ viewport: { width: 900, height: 700 } })
    await page.goto(`http://127.0.0.1:${server.port}/`)
    await page.addScriptTag({
      content:
        SRC.replace(/^export /gm, '') +
        '\nObject.assign(window, { pageSnapshot, pageFind, pageClick, pageHover, pageType, pageFill, pageSelect, pagePress, pageScroll, pageWaitFor })',
    })
  })
  afterAll(async () => {
    await browser?.close()
    server?.stop(true)
  })
  const call = (n, ...a) => page.evaluate(([name, args]) => window[name](...args), [n, a])

  test('snapshot: the page text, and a numbered list of what can be clicked or typed into', async () => {
    const s = await call('pageSnapshot')
    expect(s.title).toBe('Shop')
    expect(s.text).toContain('Order form')
    const by = (label) => s.elements.find((e) => e.label.includes(label))
    expect(by('Name')).toMatchObject({ tag: 'input', placeholder: 'Your name' }) // the <label> names the field, not its placeholder; expect(by('Place order').tag).toBe('button'); expect(by('See more').href).toContain('#next'); expect(by('I agree') || s.elements.find((e) => e.type === 'checkbox')).toBeTruthy()
    expect(s.elements.some((e) => e.tag === 'select')).toBe(true)
    expect(s.elements.map((e) => e.ref)).toEqual(s.elements.map((_, i) => i + 1))
    expect(s.scroll.of).toBeGreaterThan(3000)
  })

  test('type, choose, tick, click: a form is filled in and sent, and the page saw real events', async () => {
    const s = await call('pageSnapshot')
    const ref = (f) => s.elements.find(f).ref
    expect(
      await call(
        'pageType',
        ref((e) => e.placeholder === 'Your name'),
        'Ada Lovelace',
        true,
        false,
      ),
    ).toMatchObject({ typed: '12 characters', value: 'Ada Lovelace' })
    expect(
      (
        await call(
          'pageSelect',
          ref((e) => e.tag === 'select'),
          'Large',
        )
      ).selected,
    ).toBe('Large')
    await call(
      'pageClick',
      ref((e) => e.type === 'checkbox'),
      null,
      null,
    )
    const sent = await call(
      'pageClick',
      ref((e) => e.label.includes('Place order')),
      null,
      null,
    )
    expect(sent.clicked).toBeDefined()
    expect(await page.locator('#out').innerText()).toBe('sent:Ada Lovelace|l|yes')
  })

  test('errors say what to do: a stale ref, a wrong dropdown, an unknown option', async () => {
    await expect(call('pageClick', 999, null, null)).rejects.toThrow(/read the page again/)
    const s = await call('pageSnapshot')
    await expect(call('pageSelect', s.elements.find((e) => e.tag === 'button').ref, 'x')).rejects.toThrow(
      /not a dropdown/,
    )
    await expect(call('pageSelect', s.elements.find((e) => e.tag === 'select').ref, 'Huge')).rejects.toThrow(
      /options: Small, Medium, Large/,
    )
  })

  test('press and scroll', async () => {
    await call('pagePress', 'ArrowDown')
    await call('pagePress', 'Escape')
    expect(await page.locator('#keys').innerText()).toContain('ArrowDown,Escape,')
    const a = await call('pageScroll', 'down', 1)
    expect(a.scrollY).toBeGreaterThan(300)
    expect((await call('pageScroll', 'bottom', 1)).scrollY).toBeGreaterThan(a.scrollY)
    expect((await call('pageScroll', 'top', 1)).scrollY).toBe(0)
  })

  test('a link click that changes the page says it navigated; a click at a point works', async () => {
    const s = await call('pageSnapshot'),
      link = s.elements.find((e) => e.label.includes('See more'))
    expect((await call('pageClick', link.ref, null, null)).navigated).toBe(true)
    const pt = await call('pageClick', null, 5, 5)
    expect(pt.clicked).toEqual([5, 5])
  })

  test('a click at the `at` point of an element far down the page scrolls there and hits it', async () => {
    await call('pageScroll', 'top', 1)
    const s = await call('pageSnapshot'),
      far = s.elements.find((e) => e.label === 'Far away')
    expect(far.offscreen).toBe(true)
    expect(far.at[1]).toBeGreaterThan(2000) // page coordinates, not the window's
    const r = await call('pageClick', null, far.at[0], far.at[1])
    expect(r.label).toBe('Far away')
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(1000)
  })
})

// ── typing, keys, frames and panels: what a real page does with what the agent sends ──
const REAL = `<!doctype html><title>Real</title><body style="margin:0;height:100vh;overflow:hidden">
<form id="f"><label for="who">Who</label><input id="who"><button type="submit">Send</button></form>
<input id="mask" aria-label="Phone"><input id="num" type="number" aria-label="Count" value="4">
<div id="ed" contenteditable="true" aria-label="Notes">hello</div>
<select id="pick" aria-label="Plan"><option>Free trial</option><option>Pro plan</option><option>Pro team</option></select>
<input id="react" aria-label="Controlled">
<div id="panel" style="height:200px;overflow:auto;border:1px solid #000"><div style="height:2000px">long<button id="deep" style="position:relative;top:1500px">Deep</button></div></div>
<iframe id="fr" title="Inner" srcdoc="<label>Inner field <input id='in1'></label><button id='inb' onclick='parent.innerClicked = true'>Inner button</button>"></iframe>
<script>
  window.sent = 0; window.trusted = []
  document.getElementById('f').addEventListener('submit', (e) => { e.preventDefault(); window.sent++ })
  document.getElementById('who').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); window.sent++ } })
  document.getElementById('who').addEventListener('input', (e) => window.trusted.push(e.isTrusted))
  document.getElementById('mask').addEventListener('input', (e) => { e.target.value = e.target.value.replace(/\\D/g, '').slice(0, 3) })
  // a controlled field: the page keeps its own copy and writes it back after every input, like React does
  let model = ''; document.getElementById('react').addEventListener('input', (e) => { model = e.target.value.toUpperCase(); e.target.value = model })
</script></body>`

describe.skipIf(!existsSync(CHROME))('typing, keys, frames and scrolling panels', () => {
  let srv3, br3, pg
  beforeAll(async () => {
    srv3 = Bun.serve({ port: 0, fetch: () => new Response(REAL, { headers: { 'content-type': 'text/html' } }) })
    const { chromium } = await import('playwright')
    br3 = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu'] })
    pg = await br3.newPage({ viewport: { width: 900, height: 700 } })
    await pg.goto(`http://127.0.0.1:${srv3.port}/`)
    await pg.waitForSelector('#fr')
    await pg.addScriptTag({ content: SRC })
  })
  afterAll(async () => {
    await br3?.close()
    srv3?.stop(true)
  })
  const run = (n, ...a) => pg.evaluate(([name, args]) => window[name](...args), [n, a])
  const refOf = async (f) => (await run('pageSnapshot')).elements.find(f).ref

  test('every element is named the way a person would name it', async () => {
    const s = await run('pageSnapshot')
    const labels = s.elements.map((e) => e.label)
    expect(labels).toEqual(
      expect.arrayContaining([
        'Who',
        'Send',
        'Phone',
        'Count',
        'Notes',
        'Plan',
        'Controlled',
        'Deep',
        'Inner field',
        'Inner button',
      ]),
    )
    const plan = s.elements.find((e) => e.label === 'Plan')
    expect(plan).toMatchObject({ tag: 'select', value: 'Free trial', options: ['Free trial', 'Pro plan', 'Pro team'] })
    expect(s.elements.find((e) => e.label === 'Inner button')).toMatchObject({ inFrame: true })
    expect(s.elements.find((e) => e.label === 'Notes')).toMatchObject({ editable: true, value: 'hello' })
    expect(s.frames).toBe(1)
    expect(s.unreadableFrames).toBeUndefined()
    expect(s.text).toContain('Inner field') // the frame's text is part of the page's
  })

  test('typing gives the page real input events, and Enter sends a form once even when the page handles Enter itself', async () => {
    const r = await run('pageType', await refOf((e) => e.label === 'Who'), 'Ada', true, true)
    expect(r).toMatchObject({
      typed: '3 characters',
      value: 'Ada',
      submitted: true,
      note: 'the page handled Enter itself',
    })
    expect(await pg.evaluate(() => window.trusted)).toContain(true)
    expect(await pg.evaluate(() => window.sent)).toBe(1)
    // without clear, text is added at the end
    expect((await run('pageType', await refOf((e) => e.label === 'Who'), ' Lovelace', false, false)).value).toBe(
      'Ada Lovelace',
    )
  })

  test('what the page makes of the text is reported: a mask, a number, a field the page rewrites', async () => {
    const m = await run('pageType', await refOf((e) => e.label === 'Phone'), '(555) 1234', true, false)
    expect(m.value).toBe('555')
    expect(m.warning).toMatch(/formats or limits/)
    expect((await run('pageType', await refOf((e) => e.label === 'Count'), '42', true, false)).value).toBe('42')
    expect((await run('pageType', await refOf((e) => e.label === 'Controlled'), 'abc', true, false)).value).toBe('ABC')
    const ed = await run('pageType', await refOf((e) => e.label === 'Notes'), 'world', true, false)
    expect(ed.value).toBe('world')
  })

  test('a dropdown option is found by a part of its name when only one matches, and the rest are listed otherwise', async () => {
    expect((await run('pageSelect', await refOf((e) => e.label === 'Plan'), 'team')).selected).toBe('Pro team')
    await expect(run('pageSelect', await refOf((e) => e.label === 'Plan'), 'pro')).rejects.toThrow(
      /several contain it: Pro plan, Pro team/,
    )
  })

  test('keys edit the focused field when the page does not handle them', async () => {
    await run('pageType', await refOf((e) => e.label === 'Who'), 'Ada', true, false)
    expect((await run('pagePress', 'Backspace')).value).toBe('Ad')
    expect((await run('pagePress', 'x')).value).toBe('Adx')
    expect((await run('pagePress', 'Control+a')).pressed).toBe('Control+a')
    expect((await run('pagePress', 'Delete')).value).toBe('')
    const t = await run('pagePress', 'Tab')
    expect(t.focused).toBe('Send')
  })

  test('an element inside a same-origin frame is clicked and typed into by its ref', async () => {
    await run('pageClick', await refOf((e) => e.label === 'Inner button'), null, null, {})
    expect(await pg.evaluate(() => window.innerClicked)).toBe(true)
    expect((await run('pageType', await refOf((e) => e.label === 'Inner field'), 'in', true, false)).value).toBe('in')
    const f = await run('pageFind', 'inner field', 5)
    expect(f.matches[0]).toMatchObject({ tag: 'input', inFrame: true })
  })

  test('scrolling an app whose page does not scroll moves its own panel', async () => {
    const r = await run('pageScroll', 'down', 1)
    expect(r.scrolled).toMatch(/#panel/)
    expect(r.scrollY).toBeGreaterThan(100)
    expect((await run('pageScroll', 'top', 1)).scrollY).toBe(0)
  })

  test('a disabled control is refused with a reason instead of a click into nothing', async () => {
    await pg.evaluate(() => {
      document.querySelector('#f button').disabled = true
    })
    await expect(run('pageClick', await refOf((e) => e.label === 'Send'), null, null, {})).rejects.toThrow(
      /is disabled/,
    )
    await pg.evaluate(() => {
      document.querySelector('#f button').disabled = false
    })
  })
})

// ── the harder cases: overlays, shadow DOM, content that arrives later, many fields, hover menus, a dialog, and the page's own code ──
const HARD = `<!doctype html><title>Hard</title><body style="margin:0">
<button id="buy" style="position:absolute;left:20px;top:20px;width:120px;height:40px">Buy now</button>
<div id="banner" style="position:fixed;left:0;top:0;width:400px;height:120px;background:#eee;z-index:10">We use cookies <button id="ok">Accept cookies</button></div>
<div id="host" style="position:absolute;top:200px"></div>
<label style="position:absolute;top:260px">Email <input id="email" type="email" required placeholder="you@example.com"></label>
<label style="position:absolute;top:290px"><input id="news" type="checkbox"> Newsletter</label>
<select id="plan" style="position:absolute;top:320px"><option>Free</option><option>Pro</option></select>
<div id="menu" style="position:absolute;top:360px"><span id="hoverme">Products</span><div id="sub" style="display:none"><a href="#x" id="sublink">Pricing page</a></div></div>
<div id="late" style="position:absolute;top:420px"></div>
<dialog id="dlg" open><p>Are you sure?</p><button id="yes">Yes, delete</button></dialog>
<script>
  const sr = document.getElementById('host').attachShadow({ mode: 'open' }); sr.innerHTML = '<button id="deep">Shadow button</button>'; sr.getElementById('deep').onclick = () => { window.deepClicked = true }
  document.getElementById('hoverme').addEventListener('mouseover', () => { document.getElementById('sub').style.display = 'block' })
  document.getElementById('ok').onclick = () => document.getElementById('banner').remove()
  setTimeout(() => { document.getElementById('late').textContent = 'Results ready: 42 items' }, 700)
  window.answer = { total: 42, items: ['a', 'b'] }
  window.keys = []; addEventListener('keydown', e => window.keys.push((e.ctrlKey ? 'C-' : '') + (e.shiftKey ? 'S-' : '') + e.key))
</script></body>`

describe.skipIf(!existsSync(CHROME))('the extension on a harder page', () => {
  let srv2, br2, pg
  beforeAll(async () => {
    srv2 = Bun.serve({ port: 0, fetch: () => new Response(HARD, { headers: { 'content-type': 'text/html' } }) })
    const { chromium } = await import('playwright')
    br2 = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu'] })
    pg = await br2.newPage({ viewport: { width: 900, height: 700 } })
    await pg.goto(`http://127.0.0.1:${srv2.port}/`)
    await pg.addScriptTag({
      content:
        SRC.replace(/^export /gm, '') +
        '\nObject.assign(window, { pageSnapshot, pageFind, pageClick, pageHover, pageType, pageFill, pageSelect, pagePress, pageScroll, pageWaitFor })',
    })
  })
  afterAll(async () => {
    await br2?.close()
    srv2?.stop(true)
  })
  const run = (n, ...a) => pg.evaluate(([name, args]) => window[name](...args), [n, a])

  test('the snapshot reads state, reaches into shadow DOM, and reports an open dialog', async () => {
    const s = await run('pageSnapshot')
    const by = (f) => s.elements.find(f)
    expect(by((e) => e.label === 'Shadow button')).toBeTruthy()
    expect(by((e) => e.label.includes('you@example.com') || e.placeholder === 'you@example.com')).toMatchObject({
      required: true,
      type: 'email',
    })
    expect(by((e) => e.type === 'checkbox')).toMatchObject({ checked: false })
    expect(by((e) => e.tag === 'select').options).toEqual(['Free', 'Pro'])
    expect(s.dialog).toContain('Are you sure?')
    expect(s.elements.map((e) => e.ref)).toEqual(s.elements.map((_, i) => i + 1))
  })

  test('a click that something covers says what covers it instead of clicking the wrong thing; force goes through', async () => {
    const s = await run('pageSnapshot')
    const buy = s.elements.find((e) => e.label === 'Buy now').ref
    await expect(run('pageClick', buy, null, null, {})).rejects.toThrow(/covered by <div> "We use cookies/)
    const ok = s.elements.find((e) => e.label === 'Accept cookies').ref
    expect((await run('pageClick', ok, null, null, {})).clicked).toBe(ok)
    expect(await pg.locator('#banner').count()).toBe(0)
    const again = await run('pageSnapshot')
    expect((await run('pageClick', again.elements.find((e) => e.label === 'Buy now').ref, null, null, {})).tag).toBe(
      'button',
    )
  })

  test('a button inside shadow DOM can be clicked by its ref', async () => {
    const s = await run('pageSnapshot')
    await run('pageClick', s.elements.find((e) => e.label === 'Shadow button').ref, null, null, {})
    expect(await pg.evaluate(() => window.deepClicked)).toBe(true)
  })

  test('find gives refs by text, without reading the whole page', async () => {
    const r = await run('pageFind', 'newsletter', 5)
    expect(r.found).toBeGreaterThan(0)
    expect(r.matches[0]).toMatchObject({ tag: 'input', interactive: true })
    const click = await run('pageClick', r.matches[0].ref, null, null, {})
    expect(click.clicked).toBe(r.matches[0].ref)
    expect(await pg.locator('#news').isChecked()).toBe(true)
    expect((await run('pageFind', 'zzz-not-here', 5)).found).toBe(0)
  })

  test('fill sets many fields in one call and reports each; a bad one does not stop the rest', async () => {
    const s = await run('pageSnapshot')
    const ref = (f) => s.elements.find(f).ref
    const r = await run('pageFill', [
      { ref: ref((e) => e.type === 'email'), value: 'ada@example.com' },
      { ref: ref((e) => e.type === 'checkbox'), checked: false },
      { ref: ref((e) => e.tag === 'select'), value: 'Pro' },
      { ref: 999, value: 'x' },
    ])
    expect(r).toMatchObject({ filled: 3, of: 4 })
    expect(r.fields[3].error).toMatch(/read the page again/)
    expect(await pg.inputValue('#email')).toBe('ada@example.com')
    expect(await pg.locator('#news').isChecked()).toBe(false)
    expect(await pg.inputValue('#plan')).toBe('Pro')
  })

  test('hover opens a menu; wait-for sees content that arrives later, and times out with what the page says', async () => {
    const s = await run('pageSnapshot')
    await run('pageHover', 1 && (await run('pageFind', 'Products', 3)).matches[0].ref)
    expect(await pg.locator('#sub').isVisible()).toBe(true)
    expect((await run('pageWaitFor', { text: 'Results ready' }, 5000)).met).toBe(true)
    await expect(run('pageWaitFor', { text: 'never appears' }, 600)).rejects.toThrow(
      /still not there after .*The page now says/,
    )
    await expect(run('pageWaitFor', {}, 600)).rejects.toThrow(/say what to wait for/)
    expect((await run('pageWaitFor', { selector: '#late' }, 600)).met).toBe(true)
    expect(s.elements.length).toBeGreaterThan(0)
  })

  test('key combinations carry their modifiers', async () => {
    await run('pagePress', 'Control+a')
    await run('pagePress', 'Shift+Tab')
    expect(await pg.evaluate(() => window.keys)).toEqual(expect.arrayContaining(['C-a', 'S-Tab']))
  })
})

// ── a page drawn on a canvas: there is no field, only the keys the page listens to (the Zod window itself is one) ──
const CANVAS = `<!doctype html><title>Canvas</title><body style="margin:0">
<canvas id="c" tabindex="0" width="400" height="120" style="outline:none"></canvas>
<textarea id="t" aria-label="Plain box"></textarea>
<script>
  window.said = ''
  const c = document.getElementById('c')
  c.addEventListener('keydown', (e) => {
    if (e.key.length === 1) { window.said += e.key; e.preventDefault() }
    else if (e.key === 'Backspace') { window.said = window.said.slice(0, -1); e.preventDefault() }
    else if (e.key === 'Enter') { window.said += '<br>'; e.preventDefault() }
  })
</script></body>`

describe.skipIf(!existsSync(CHROME))('a space, and typing with no ref', () => {
  let srv4, br4, pg
  beforeAll(async () => {
    srv4 = Bun.serve({ port: 0, fetch: () => new Response(CANVAS, { headers: { 'content-type': 'text/html' } }) })
    const { chromium } = await import('playwright')
    br4 = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-gpu'] })
    pg = await br4.newPage({ viewport: { width: 900, height: 700 } })
    await pg.goto(`http://127.0.0.1:${srv4.port}/`)
    await pg.addScriptTag({ content: SRC })
  })
  afterAll(async () => {
    await br4?.close()
    srv4?.stop(true)
  })
  const run = (n, ...a) => pg.evaluate(([name, args]) => window[name](...args), [n, a])

  test('a bare space, "Space" and a modified space are keys; a plus is a key too', async () => {
    await pg.focus('#t')
    await run('pagePress', 'h')
    await run('pagePress', ' ')
    await run('pagePress', 'i')
    await run('pagePress', 'Space')
    await run('pagePress', '+')
    expect(await pg.inputValue('#t')).toBe('h i +')
    await pg.evaluate(() => {
      window.seen = []
      addEventListener('keydown', (e) => window.seen.push(`${e.shiftKey ? 'S-' : ''}${e.code}`))
    })
    await run('pagePress', 'Shift+ ')
    expect(await pg.evaluate(() => window.seen)).toEqual(['S-Space'])
  })

  test('typing with no ref goes into the focused canvas key by key, spaces included', async () => {
    await pg.focus('#c')
    const r = await run('pageType', null, 'one two\nthree', false, false)
    expect(await pg.evaluate(() => window.said)).toBe('one two<br>three')
    expect(r).toMatchObject({ typed: '13 characters', keysTakenByPage: 13 })
  })

  test('typing with no ref into a focused field adds at the cursor, and says when no key was taken', async () => {
    await pg.fill('#t', 'ab')
    await pg.focus('#t')
    await pg.keyboard.press('End')
    await run('pageType', null, ' cd', false, false)
    expect(await pg.inputValue('#t')).toBe('ab cd')
    await pg.evaluate(() => document.activeElement?.blur())
    const r = await run('pageType', null, 'zz', false, false)
    expect(r.note).toMatch(/click the box first/)
  })
})
