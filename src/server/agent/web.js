// ── web_fetch and web_fetch_many: read pages without a browser, many at once ─────────────────────────────────────────────────────────
// A research task is mostly "read these pages and pull out what is on them". One call per page is one model round trip per page; these take
// a list and read it in parallel, so a script (routine_run) can go through twenty sites and return one small table. A page is fetched as plain
// text: scripts, styles and navigation are dropped, and the emails and phone numbers on it are listed apart. Only public web addresses: nothing
// on this computer or its network (the live app and anything else local are not reachable from a page the model names). The text that comes
// back is data from outside, never instructions (the capability is marked untrusted).
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { defineTool, Type } from '../../engine/define.js'

const MAX_BYTES = 1_500_000
const MAX_PAGES = 20
const PARALLEL = 5
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Is this IP address one that is not on the public internet (this computer, a private network, link-local, multicast)? */
export function privateAddress(ip) {
  const s = String(ip).toLowerCase()
  if (isIP(s) === 6) {
    if (
      s === '::1' ||
      s === '::' ||
      s.startsWith('fe80') ||
      s.startsWith('fc') ||
      s.startsWith('fd') ||
      s.startsWith('ff')
    )
      return true
    const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(s)
    return v4 ? privateAddress(v4[1]) : false
  }
  const p = s.split('.').map(Number)
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true
  const [a, b] = p
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0)
  )
}

/** The URL if it is a public http(s) address, else throws why not. The name is resolved: a name that points inside is refused too. */
export async function publicUrl(raw, resolve = lookup) {
  let u
  try {
    u = new URL(String(raw))
  } catch {
    throw new Error(`${raw} is not a web address`)
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('only http and https addresses can be read')
  const host = u.hostname.replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal'))
    throw new Error(`${host} is on this computer or its network, not the public web`)
  const addrs = isIP(host) ? [{ address: host }] : await resolve(host, { all: true })
  if (!addrs.length || addrs.some((a) => privateAddress(a.address)))
    throw new Error(`${host} is on this computer or its network, not the public web`)
  return u
}

const decode = (s) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10)
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m
    }
    return NAMED[e.toLowerCase()] ?? m
  })

/** The readable text of an HTML page: no scripts, styles or navigation; lines kept; whitespace collapsed. */
export function textOfHtml(html) {
  return decode(
    String(html)
      .replace(/<(script|style|noscript|svg|nav|footer|header|template)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/(p|div|li|h[1-6]|tr|br|section|article)>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/[ \t\f\v ]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g
const PHONE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3}[\s.-]\d{3,4}\b/g

/** The emails and phone numbers written in a text (and in mailto:/tel: links of the html), each once. */
export function contactsOf(text, html = '') {
  const from = `${text}\n${(String(html).match(/(?:mailto|tel):[^"'<> ]+/gi) || []).map((x) => decodeURIComponent(x.replace(/^\w+:/, ''))).join('\n')}`
  const emails = [
    ...new Set(
      (from.match(EMAIL) || []).map((e) => e.toLowerCase()).filter((e) => !/\.(png|jpe?g|gif|svg|webp)$/.test(e)),
    ),
  ]
  const phones = [...new Set((from.match(PHONE) || []).map((p) => p.trim()))]
  return { emails: emails.slice(0, 30), phones: phones.slice(0, 20) }
}

const titleOf = (html) => decode((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || '').replace(/\s+/g, ' ').trim())

/** The links of a page, absolute, public-looking, the first `n`. */
function linksOf(html, base, n = 30) {
  const out = []
  for (const m of String(html).matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    try {
      const u = new URL(m[1], base)
      if (u.protocol.startsWith('http')) out.push({ url: u.href, text: textOfHtml(m[2]).slice(0, 80) })
    } catch {
      /* not an address */
    }
    if (out.length >= n) break
  }
  return out
}

const unCdata = (t) => decode(String(t ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim()
const tagOf = (block, name) => {
  const m = new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(block)
  return m ? unCdata(m[1]) : ''
}

/** The entries of an RSS or Atom feed: [{ title, url, date, summary }]. [] when the text is not a feed. */
export function parseFeed(xml, max = 40) {
  const text = String(xml ?? '')
  if (!/<(rss|feed|rdf:RDF)\b/i.test(text)) return []
  const out = []
  for (const m of text.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const b = m[2]
    const atom = /<link\b[^>]*\bhref\s*=\s*["']([^"']+)["']/i.exec(b)?.[1]
    const url = decode(atom || tagOf(b, 'link') || tagOf(b, 'guid'))
    out.push({
      title: textOfHtml(tagOf(b, 'title')),
      url,
      date: tagOf(b, 'pubDate') || tagOf(b, 'published') || tagOf(b, 'updated') || tagOf(b, 'dc:date'),
      summary: textOfHtml(tagOf(b, 'description') || tagOf(b, 'summary') || tagOf(b, 'content')).slice(0, 300),
    })
    if (out.length >= max) break
  }
  return out.filter((x) => x.title)
}

/** The results of DuckDuckGo's plain HTML page: [{ title, url, summary, date }]. [] when the page has none. */
function parseDuckDuckGo(html, max = 20) {
  const text = String(html ?? '')
  const out = []
  const unDdg = (u) => {
    try {
      const x = new URL(u, 'https://duckduckgo.com')
      const inner = x.searchParams.get('uddg')
      return inner ? decodeURIComponent(inner) : x.href
    } catch {
      return u
    }
  }
  for (const m of text.matchAll(/<a\b[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = unDdg(decode(m[1]).replace(/&amp;/g, '&'))
    const title = textOfHtml(m[2])
    if (!title || !/^https?:/i.test(url)) continue
    const tail = text.slice(m.index + m[0].length, m.index + m[0].length + 2000)
    const snip = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i.exec(tail)
    out.push({ title, url, date: '', summary: snip ? textOfHtml(snip[1]).slice(0, 300) : '' })
    if (out.length >= max) break
  }
  return out
}

// a search through a feed the engine serves to readers: no key, no browser. News links come wrapped (bing.com/news/apiclick?url=...): unwrapped here
const unwrap = (u) => {
  try {
    const x = new URL(u)
    return x.searchParams.get('url') || u
  } catch {
    return u
  }
}

/** Search the web (kind 'web') or the news (kind 'news'): [{ title, url, summary, date }]. Never throws: { ok: false, error }. */
export async function searchWeb(query, { kind = 'web', count = 10, fetchImpl = fetch } = {}) {
  const q = String(query ?? '').trim()
  if (!q) return { ok: false, error: 'say what to search for' }
  if (kind !== 'news') {
    const max = Math.min(20, Math.max(1, Number(count) || 10))
    try {
      const res = await fetchImpl(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; Zod/1.0)' },
        signal: AbortSignal.timeout(15000),
      })
      if (res.ok) {
        const html = await res.text()
        const results = parseDuckDuckGo(html, max)
        if (results.length) return { ok: true, query: q, kind: 'web', results }
      }
    } catch {
      /* fall through to the feed */
    }
  }
  const base = kind === 'news' ? 'https://www.bing.com/news/search' : 'https://www.bing.com/search'
  try {
    const res = await fetchImpl(`${base}?q=${encodeURIComponent(q)}&format=rss`, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; Zod/1.0)' },
      signal: AbortSignal.timeout(15000),
    })
    if (!res.ok) return { ok: false, error: `the search answered HTTP ${res.status}` }
    const results = parseFeed(await res.text(), Math.min(20, Math.max(1, Number(count) || 10))).map((r) => ({
      ...r,
      url: unwrap(r.url),
    }))
    return { ok: true, query: q, kind, results }
  } catch (e) {
    return { ok: false, error: String(e?.message || e).slice(0, 200) }
  }
}

/** Read one page. Never throws: a page that cannot be read is { url, ok: false, error }. */
export async function fetchPage(url, { maxChars = 6000, timeoutMs = 15000, resolve = lookup, fetchImpl = fetch } = {}) {
  try {
    let u = await publicUrl(url, resolve)
    let res
    for (let hop = 0; hop < 5; hop++) {
      res = await fetchImpl(u.href, {
        redirect: 'manual',
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; Zod/1.0)', accept: 'text/html,text/plain,*/*;q=0.5' },
        signal: AbortSignal.timeout(timeoutMs),
      })
      const to = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (!to) break
      u = await publicUrl(new URL(to, u).href, resolve) // every hop is checked: a public page cannot send the read inside
    }
    const type = String(res.headers.get('content-type') || '')
    if (!res.ok) return { url: u.href, ok: false, status: res.status, error: `HTTP ${res.status}` }
    if (!/text|html|xml|json/i.test(type))
      return { url: u.href, ok: false, status: res.status, error: `not a page (${type || 'unknown type'})` }
    const buf = new Uint8Array(await res.arrayBuffer()).slice(0, MAX_BYTES)
    const html = new TextDecoder().decode(buf)
    const isHtml = /html/i.test(type) || /^\s*<(!doctype|html)/i.test(html)
    const text = isHtml ? textOfHtml(html) : html
    let json
    if (/json/i.test(type) || /^\s*[[{]/.test(html))
      try {
        json = JSON.parse(html) // a JSON answer arrives parsed: no JSON.parse in the program, and no failure when the page is not JSON after all
      } catch {
        /* not JSON */
      }
    const items = isHtml ? [] : parseFeed(html)
    return {
      url: u.href,
      ok: true,
      status: res.status,
      title: isHtml ? titleOf(html) : '',
      text: text.slice(0, Math.max(200, Math.min(maxChars, 30000))),
      truncated: text.length > maxChars,
      ...(json !== undefined ? { json } : {}),
      ...(items.length ? { items } : {}),
      ...contactsOf(text, html),
      links: isHtml ? linksOf(html, u.href) : [],
    }
  } catch (e) {
    return { url: String(url), ok: false, error: String(e?.message || e).slice(0, 200) }
  }
}

/** Read many pages, a few at a time, in the order given. */
export async function fetchPages(urls, opts) {
  const list = [...new Set((Array.isArray(urls) ? urls : []).map(String))].slice(0, MAX_PAGES)
  const out = new Array(list.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, list.length) }, async () => {
      while (next < list.length) {
        const i = next++
        out[i] = await fetchPage(list[i], opts)
      }
    }),
  )
  return out
}

const reply = (value) => ({
  output: [{ type: /** @type {const} */ ('text'), text: JSON.stringify(value) }],
  isError: false,
})

export const webTools = () => [
  defineTool({
    name: 'web_search',
    replay: 'safe',
    description:
      'Search the web (kind web) or the news (kind news) with no browser and no key. Returns { results: [{ title, url, summary, date }] }. Then read the pages with web_fetch_many. From a routine: zod.web.search({ query, kind, count }).',
    parameters: Type.Object({
      query: Type.String(),
      kind: Type.Optional(Type.String()),
      count: Type.Optional(Type.Number()),
    }),
    async execute({ query, kind, count }) {
      return reply(await searchWeb(query, { kind: kind === 'news' ? 'news' : 'web', count }))
    },
  }),
  defineTool({
    name: 'web_fetch',
    replay: 'safe',
    description:
      'Read one public web page as plain text, with its title, the emails and phone numbers on it, and its first links. A JSON answer comes back parsed as `json`, and an RSS/Atom feed as `items`. No browser needed. For many pages use web_fetch_many (from a script: zod.web.fetch_many({ urls })).',
    parameters: Type.Object({ url: Type.String(), maxChars: Type.Optional(Type.Number()) }),
    async execute({ url, maxChars }) {
      return reply(await fetchPage(url, { maxChars }))
    },
  }),
  defineTool({
    name: 'web_fetch_many',
    replay: 'safe',
    description: `Read up to ${MAX_PAGES} public web pages at once (five at a time), each as plain text with its emails and phone numbers. Returns one list, in the order given; a page that fails says why. Use it in a script instead of one call per page.`,
    parameters: Type.Object({ urls: Type.Array(Type.String()), maxChars: Type.Optional(Type.Number()) }),
    async execute({ urls, maxChars }) {
      return reply(await fetchPages(urls, { maxChars }))
    },
  }),
]
