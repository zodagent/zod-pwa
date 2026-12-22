import { expect, test } from 'bun:test'
import { buildGraph, parseLinks, parseTags, titleOf } from '../../src/shared/links.js'

test('links: [[Note]], [[Note|alias]] and [[Note#Heading]] are links; code is not read', () => {
  const text =
    'See [[Budget]] and [[Trip plan|the trip]] and [[Notes#Ideas]].\n`[[inline]]`\n```\n[[fenced]]\n```\n<!-- [[comment]] -->'
  expect(parseLinks(text)).toEqual([
    { target: 'Budget', heading: '', alias: '' },
    { target: 'Trip plan', heading: '', alias: 'the trip' },
    { target: 'Notes', heading: 'Ideas', alias: '' },
  ])
})

test('tags: #tag in text, not a heading, a url fragment or code', () => {
  expect(parseTags('# Title\nWork #Idea and #todo/now, see https://x.dev/a#frag and `#code`\n#idea')).toEqual([
    'idea',
    'todo/now',
  ])
})

test('a title is the front matter title, else the first heading, else the file name', () => {
  expect(titleOf('a/b.md', '---\ntitle: From front matter\n---\n# Heading')).toBe('From front matter')
  expect(titleOf('a/b.md', 'text\n# The heading\nmore')).toBe('The heading')
  expect(titleOf('a/my-note.md', 'no heading')).toBe('my-note')
})

test('the graph: links resolve by path, file name or title; backlinks, tags and missing targets come out', () => {
  const g = buildGraph([
    { path: 'notes/budget.md', text: '# Budget plan\nSee [[trip]] and [[Budget plan]] #money' },
    { path: 'notes/trip.md', text: '# Trip\nBack to [[budget]] and [[Ghost]] #money #fun' },
    {
      path: 'chats/c1.md',
      text: '# A chat\n\n## assistant\n\nI used [[notes/trip]] and [[Trip]].\n    - tool x ok #t1 · {}',
    },
    { path: 'routines/daily.js', text: '// weekdays 09:00 — send the [[budget]]\nasync () => 1' },
  ])
  expect(g.links).toContainEqual({ from: 'notes/budget.md', to: 'notes/trip.md' })
  expect(g.links).toContainEqual({ from: 'chats/c1.md', to: 'notes/trip.md' })
  expect(g.links.filter((l) => l.from === 'chats/c1.md' && l.to === 'notes/trip.md')).toHaveLength(1) // two links to one file are one edge
  expect(g.links).not.toContainEqual({ from: 'notes/budget.md', to: 'notes/budget.md' }) // a note linking to itself is no edge
  expect(g.backlinks['notes/trip.md'].sort()).toEqual(['chats/c1.md', 'notes/budget.md'])
  expect(g.backlinks['notes/budget.md'].sort()).toEqual(['notes/trip.md', 'routines/daily.js'])
  expect(g.tags.money).toEqual(['notes/budget.md', 'notes/trip.md'])
  expect(g.tags.t1).toBeUndefined() // a chat's tool line is not a tag
  expect(g.unresolved).toEqual([{ from: 'notes/trip.md', target: 'Ghost' }])
  expect(g.nodes.find((n) => n.path === 'routines/daily.js').kind).toBe('routine')
  expect(g.nodes.find((n) => n.path === 'chats/c1.md').kind).toBe('chat')
})
