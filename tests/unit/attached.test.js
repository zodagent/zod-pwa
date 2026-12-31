import { expect, test } from 'bun:test'
import {
  byPath,
  filesOutcome,
  pasteOutcome,
  pathsIn,
  replyTo,
  splitAttached,
  userParts,
  withAttached,
  wordsFirst,
} from '../../src/client/three/canvas/attached.js'

const list = [byPath('/home/me/my news.md'), byPath('/home/me/Work', 'folder'), { name: 'haiku', kind: 'skill' }]

test('what is attached goes with the words as paths and names, and comes back the same', () => {
  const sent = withAttached('compare\n\nthese', list)
  // zod-daemon hub/attached_test.go reads this same shape
  expect(sent).toBe(
    'compare\n\nthese\n\nAttached (by path, read when needed):\n- file: /home/me/my news.md\n- folder: /home/me/Work\n- skill: @[haiku]',
  )
  expect(splitAttached(sent)).toEqual({ text: 'compare\n\nthese', list })
  expect(splitAttached(withAttached('', list))).toEqual({ text: '', list })
  expect(withAttached('hi', [])).toBe('hi')
  expect(userParts('hi')).toEqual({ t: 'hi', files: [], fileRefs: [] })
})

test('a dropped file is attached by path only when its path came along', () => {
  expect(pathsIn('file:///home/me/my%20news.md\r\n', ['my news.md'])).toEqual(['/home/me/my news.md'])
  expect(pathsIn('/home/me/a.md', ['a.md'])).toEqual(['/home/me/a.md'])
  expect(pathsIn('https://x.com/a.md\n/etc/passwd', ['a.md'])).toEqual([])
})

test('the file window: chosen, closed, and why it could not open', () => {
  const here = { paired: true, remote: '' }
  expect(filesOutcome(here, { ok: true, paths: ['/a'] })).toEqual({ paths: ['/a'] })
  expect(filesOutcome(here, { ok: true, path: '/dir' })).toEqual({ paths: ['/dir'] })
  expect(filesOutcome(here, { ok: false, cancelled: true })).toEqual({})
  const old = "this route is not in the daemon's hub yet: /api/workspace/pick-files"
  expect(filesOutcome(here, { ok: false, error: old }).error).toContain('Update your Zod daemon')
  expect(filesOutcome({ paired: false }, null).error).toContain('needs the Zod daemon')
})

test('a reply quotes the message it is to, and comes back the same', () => {
  const re = replyTo('## Done\n\nAll **3** tests pass.\n')
  expect(re.name).toBe('Done All 3 tests pass.')
  const sent = withAttached('why three?', [re, ...list.slice(0, 1)])
  expect(sent).toBe(
    'why three?\n\nIn reply to your message:\n> ## Done\n> \n> All **3** tests pass.\n\nAttached (by path, read when needed):\n- file: /home/me/my news.md',
  )
  expect(splitAttached(sent)).toEqual({ text: 'why three?', list: [re, list[0]] })
  const long = replyTo(`start ${'x '.repeat(3000)}end`)
  expect(long.text.length).toBeLessThan(1600)
  expect(long.text).toMatch(/^start [\s\S]*\[…\][\s\S]*end$/)
  expect(splitAttached(withAttached('and?', [long]))).toEqual({ text: 'and?', list: [long] })
})

test('a pasted picture is attached, unless it only came along with words', () => {
  const shot = [{ name: 'image.png', type: 'image/png' }]
  expect(wordsFirst(shot, '')).toBe(false)
  expect(wordsFirst(shot, 'https://x.com/cat.png')).toBe(false)
  expect(wordsFirst(shot, 'a\t1\nb\t2')).toBe(true)
  expect(wordsFirst([{ name: 'cat.png', type: 'image/png' }], 'cat.png')).toBe(false)
  expect(pasteOutcome({ ok: true, path: '/kept/a.png' })).toEqual({ path: '/kept/a.png' })
  const old = "this route is not in the daemon's hub yet: /api/workspace/paste-picture"
  expect(pasteOutcome({ ok: false, error: old }).error).toContain('Update your Zod daemon')
  expect(pasteOutcome({ ok: false, error: 'disk full' }).error).toContain('disk full')
})
