// One-line previews read as words: tool arguments without JSON braces, chat text without markdown or HTML.
import { describe, expect, test } from 'bun:test'
import { plainText, readableArgs } from '../../src/shared/text/readable.js'

describe('readableArgs', () => {
  test('an object reads as its fields', () => {
    expect(readableArgs({ name: 'month-end-close' })).toBe('name: month-end-close')
    expect(readableArgs({ q: 'Fabrikam', sources: ['memory', 'help'], k: 10 })).toBe(
      'q: Fabrikam · sources: memory, help · k: 10',
    )
  })
  test('a JSON string, whole or cut short, reads the same way', () => {
    expect(readableArgs('{"name":"Chase the big ones","dry":false}')).toBe('name: Chase the big ones · dry: false')
    expect(readableArgs('{"skill":"Month-end close","instructions":"# Steps\\n1. `shop_list` and…')).toBe(
      'skill: Month-end close · instructions: Steps 1. shop_list and',
    )
  })
  test('empty fields are left out, plain text passes through, long text is clipped', () => {
    expect(readableArgs({ a: '', b: null, c: [], d: 'x' })).toBe('d: x')
    expect(readableArgs('just words')).toBe('just words')
    expect(readableArgs({}, 10)).toBe('')
    expect(readableArgs({ text: 'a'.repeat(50) }, 20)).toBe(`text: ${'a'.repeat(14)}…`)
  })
})

describe('plainText', () => {
  test('markdown marks, links and headings go, the words stay', () => {
    expect(plainText('**October so far:** income $1,512')).toBe('October so far: income $1,512')
    expect(plainText('Draft created: [SO-00012](#bk-open/x) for *Birch Cafe*')).toBe(
      'Draft created: SO-00012 for Birch Cafe',
    )
    expect(plainText('### Dashboard\n- one\n- two')).toBe('Dashboard one two')
  })
  test('code fences and HTML the chat draws are not text', () => {
    expect(plainText('yes · ```js\nconst a = 1\n```')).toBe('yes')
    expect(plainText('<div class="grid"><b>Cash</b> 5,008</div>')).toBe('Cash 5,008')
  })
  test('a table reads as its cells', () => {
    expect(plainText('| a | b |\n|---|---|\n| 1 | 2 |')).toBe('a · b 1 · 2')
  })
})
