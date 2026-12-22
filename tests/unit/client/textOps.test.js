import { describe, expect, test } from 'bun:test'
import {
  indexAtX,
  lineBounds,
  lineMove,
  nextWord,
  prevWord,
  spanOf,
  wordAt,
  wrapSpans,
} from '../../../src/client/three/canvas/textOps.js'

const m = (t) => t.length * 10 // every character is 10px wide

describe('word stops', () => {
  test('prevWord / nextWord skip spaces then the word', () => {
    expect(prevWord('hello big world', 15)).toBe(10)
    expect(prevWord('hello big world', 10)).toBe(6)
    expect(prevWord('  hi', 4)).toBe(2)
    expect(nextWord('hello big world', 0)).toBe(5)
    expect(nextWord('hello big world', 5)).toBe(9)
    expect(nextWord('a', 1)).toBe(1)
  })
  test('wordAt picks the word under the pointer', () => {
    expect(wordAt('hello big', 7)).toEqual([6, 9])
    expect(wordAt('hello big', 5)).toEqual([5, 6])
    expect(wordAt('', 0)).toEqual([0, 0])
  })
})

describe('lines', () => {
  const s = 'abc\nde\nfghij'
  test('lineBounds', () => {
    expect(lineBounds(s, 1)).toEqual([0, 3])
    expect(lineBounds(s, 4)).toEqual([4, 6])
    expect(lineBounds(s, 12)).toEqual([7, 12])
  })
  test('lineMove keeps the column and stops at the ends', () => {
    expect(lineMove(s, 2, 1)).toBe(6)
    expect(lineMove(s, 9, -1)).toBe(6)
    expect(lineMove(s, 1, -1)).toBeNull()
    expect(lineMove(s, 11, 1)).toBeNull()
  })
})

describe('pointer to index', () => {
  test('nearest character boundary', () => {
    expect(indexAtX('hello', 100, 99, m)).toBe(0)
    expect(indexAtX('hello', 100, 114, m)).toBe(1)
    expect(indexAtX('hello', 100, 116, m)).toBe(2)
    expect(indexAtX('hello', 100, 999, m)).toBe(5)
  })
})

describe('wrapSpans', () => {
  test('keeps the index each line starts at, dropping only wrap spaces', () => {
    const sp = wrapSpans('aaa bbb ccc', 70, m)
    expect(sp.map((l) => l.t)).toEqual(['aaa bbb', 'ccc'])
    expect(sp.map((l) => l.start)).toEqual([0, 8])
    const sp2 = wrapSpans('aaaa bbbb', 50, m)
    expect(sp2.map((l) => l.t)).toEqual(['aaaa ', 'bbbb'])
    expect(sp2[1].start).toBe(5)
  })
  test('newlines start a line, an empty line is kept', () => {
    const sp = wrapSpans('a\n\nb', 100, m)
    expect(sp).toEqual([
      { t: 'a', start: 0 },
      { t: '', start: 2 },
      { t: 'b', start: 3 },
    ])
  })
  test('an overlong word is cut and every character stays reachable', () => {
    const sp = wrapSpans('abcdefghij', 40, m)
    expect(sp.map((l) => l.t).join('')).toBe('abcdefghij')
    expect(sp.map((l) => l.start)).toEqual([0, 4, 8])
  })
  test('spanOf finds the line and column of a position', () => {
    const sp = wrapSpans('aaa bbb ccc', 70, m)
    expect(spanOf(sp, 9)).toEqual({ li: 1, col: 1 })
    expect(spanOf(sp, 11)).toEqual({ li: 1, col: 3 })
    expect(spanOf(sp, 0)).toEqual({ li: 0, col: 0 })
  })
})
