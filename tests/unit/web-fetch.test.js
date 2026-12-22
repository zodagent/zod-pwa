import { describe, expect, test } from 'bun:test'
import { contactsOf, fetchPage, fetchPages, privateAddress, publicUrl, textOfHtml } from '../../src/server/agent/web.js'

const PUBLIC = async () => [{ address: '93.184.216.34' }]
const html = (body, title = 'T') =>
  `<html><head><title>${title}</title><script>var x=1</script></head><body><nav>menu</nav>${body}</body></html>`
const page = (body, init = {}) => new Response(body, { status: 200, headers: { 'content-type': 'text/html' }, ...init })

describe('which addresses may be read', () => {
  test('this computer, private networks and link-local addresses are refused, public ones are not', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '192.168.0.9',
      '172.16.5.5',
      '169.254.169.254',
      '0.0.0.0',
      '::1',
      'fd00::1',
      '::ffff:127.0.0.1',
    ])
      expect(privateAddress(ip)).toBe(true)
    for (const ip of ['93.184.216.34', '8.8.8.8', '2606:4700::1111']) expect(privateAddress(ip)).toBe(false)
  })

  test('only http(s); localhost names and names that resolve inside are refused', async () => {
    await expect(publicUrl('file:///etc/passwd', PUBLIC)).rejects.toThrow(/http/)
    await expect(publicUrl('http://localhost:8790/api', PUBLIC)).rejects.toThrow(/this computer/)
    await expect(publicUrl('http://127.0.0.1:8890/', PUBLIC)).rejects.toThrow(/this computer/)
    await expect(publicUrl('http://evil.example/', async () => [{ address: '10.0.0.5' }])).rejects.toThrow(
      /this computer/,
    )
    expect((await publicUrl('https://example.com/a', PUBLIC)).href).toBe('https://example.com/a')
  })
})

describe('reading a page', () => {
  test('text without scripts and menus, the title, and the emails and phone numbers on it', async () => {
    const body = html(
      '<h1>Acme Billing</h1><p>Write to <a href="mailto:Sales@Acme.com">us</a> or call +1 415-555-0134.</p><p>a &amp; b</p>',
      'Acme &amp; Co',
    )
    const r = await fetchPage('https://acme.example/', { resolve: PUBLIC, fetchImpl: async () => page(body) })
    expect(r).toMatchObject({ ok: true, title: 'Acme & Co', emails: ['sales@acme.com'] })
    expect(r.text).toContain('Acme Billing')
    expect(r.text).toContain('a & b')
    expect(r.text).not.toContain('menu')
    expect(r.text).not.toContain('var x')
    expect(r.phones[0]).toContain('555-0134')
  })

  test('a redirect to a private address is refused at that hop, and a failure is a value, never a throw', async () => {
    const hop = async () => new Response('', { status: 302, headers: { location: 'http://169.254.169.254/latest' } })
    const r = await fetchPage('https://a.example/', { resolve: PUBLIC, fetchImpl: hop })
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/this computer/)
    const down = await fetchPage('https://a.example/', {
      resolve: PUBLIC,
      fetchImpl: async () => page('no', { status: 503 }),
    })
    expect(down).toMatchObject({ ok: false, status: 503 })
  })

  test('many pages: in the order given, each its own result, duplicates once', async () => {
    const seen = []
    const fetchImpl = async (u) => {
      seen.push(u)
      return u.includes('bad') ? page('x', { status: 404 }) : page(html(`<p>page ${u}</p>`))
    }
    const rs = await fetchPages(
      ['https://a.example/1', 'https://a.example/bad', 'https://a.example/1', 'https://a.example/3'],
      { resolve: PUBLIC, fetchImpl },
    )
    expect(rs.map((r) => r.ok)).toEqual([true, false, true])
    expect(rs[0].url).toBe('https://a.example/1')
    expect(seen.length).toBe(3)
  })
})

test('textOfHtml and contactsOf on their own', () => {
  expect(textOfHtml('<p>one</p><p>two&nbsp;three</p>')).toBe('one\ntwo three')
  expect(contactsOf('mail a@b.io, A@B.io and logo@2x.png').emails).toEqual(['a@b.io'])
})

test('a script reaches them as zod.web.fetch and zod.web.fetch_many: declared read, and marked as data from outside', async () => {
  const { createRegistry } = await import('../../src/shared/capability/kernel.js')
  const { governTools } = await import('../../src/server/capability/declared.js')
  const { webTools } = await import('../../src/server/agent/web.js')
  const reg = createRegistry()
  governTools(webTools(), reg)
  expect(reg.get('web.fetch')).toMatchObject({ risk: 'read', untrusted: true })
  expect(reg.get('web.fetch_many')).toMatchObject({ risk: 'read', untrusted: true })
})

describe('feeds, search and JSON answers', () => {
  const RSS = `<?xml version="1.0"?><rss version="2.0"><channel><title>T</title>
    <item><title><![CDATA[Gold &amp; oil rise]]></title><link>https://n.example/a</link><pubDate>Wed, 16 Dec 2026 10:00:00 GMT</pubDate><description><![CDATA[<p>Prices <b>up</b></p>]]></description></item>
    <item><title>Second</title><link>https://n.example/b</link></item></channel></rss>`

  test('an RSS or Atom feed becomes items, and a page that is not a feed has none', async () => {
    const { parseFeed } = await import('../../src/server/agent/web.js')
    const items = parseFeed(RSS)
    expect(items.map((i) => i.title)).toEqual(['Gold & oil rise', 'Second'])
    expect(items[0]).toMatchObject({ url: 'https://n.example/a', summary: 'Prices up' })
    const atom =
      '<feed><entry><title>A</title><link href="https://a.example/1"/><updated>2026-12-16</updated></entry></feed>'
    expect(parseFeed(atom)[0]).toMatchObject({ title: 'A', url: 'https://a.example/1', date: '2026-12-16' })
    expect(parseFeed('<html><item>x</item></html>')).toEqual([])
  })

  test('fetch gives a feed as items and a JSON answer parsed; a page that only looks like JSON is text', async () => {
    const as = (body, type) => async () => new Response(body, { status: 200, headers: { 'content-type': type } })
    const feed = await fetchPage('https://n.example/feed', {
      resolve: PUBLIC,
      fetchImpl: as(RSS, 'application/rss+xml'),
    })
    expect(feed.items).toHaveLength(2)
    const j = await fetchPage('https://api.example/p', {
      resolve: PUBLIC,
      fetchImpl: as('{"btc":{"usd":43000}}', 'application/json'),
    })
    expect(j.json).toEqual({ btc: { usd: 43000 } })
    const bad = await fetchPage('https://api.example/q', {
      resolve: PUBLIC,
      fetchImpl: as('{ not json', 'application/json'),
    })
    expect(bad.ok).toBe(true)
    expect(bad.json).toBeUndefined()
  })

  test('search through a feed: news links are unwrapped, a failure is a value', async () => {
    const { searchWeb } = await import('../../src/server/agent/web.js')
    const wrapped = RSS.replace(
      'https://n.example/a',
      'https://www.bing.com/news/apiclick.aspx?ref=x&amp;url=https%3a%2f%2fn.example%2freal',
    )
    const r = await searchWeb('gold', {
      kind: 'news',
      count: 5,
      fetchImpl: async (u) =>
        u.includes('/news/search') ? new Response(wrapped) : new Response('no', { status: 500 }),
    })
    expect(r.results[0].url).toBe('https://n.example/real')
    const web = await searchWeb('gold', { fetchImpl: async () => new Response('no', { status: 500 }) })
    expect(web).toMatchObject({ ok: false })
    expect((await searchWeb('  ')).ok).toBe(false)
  })
})
