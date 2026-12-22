import { afterAll, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  currentName,
  fileNameOf,
  freeName,
  migrate,
  pictureOf,
  slugOf,
  variantsOf,
} from '../../src/server/desktop/wallpaper-files.js'

const dirs = []
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), 'zod-wallfiles-'))
  dirs.push(d)
  return d
}
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))
const sha = (u) => createHash('sha1').update(u).digest('hex').slice(0, 24)
const BASE = 'https://raw.githubusercontent.com/not-ayan/storage/main/main/'

test('a picture is kept under its own name, with its variants named after it', () => {
  expect(fileNameOf(`${BASE}knight-reading-in-rain-01.png`)).toBe('knight-reading-in-rain-01.png')
  expect(fileNameOf(`${BASE}Night%20Mountain--1.JPG`)).toBe('night-mountain-1.jpg')
  expect(variantsOf('a.png')).toEqual({
    original: 'a.png',
    hq: 'a.png.hq.jpg',
    thumb: 'a.png.thumb.jpg',
    preview: 'a.png.preview.webp',
  })
  // the same name as a .png and a .jpg stays two pictures
  expect(variantsOf(fileNameOf(`${BASE}image-3.png`)).thumb).not.toBe(
    variantsOf(fileNameOf(`${BASE}image-3.jpg`)).thumb,
  )
  // a name with no letters (an emoji) gets a short code, never an empty name
  expect(fileNameOf(`${BASE}%F0%9F%8D%83.png`)).toMatch(/^wallpaper-[0-9a-f]{8}\.png$/)
  expect(slugOf('  Hello, World!! ')).toBe('hello-world')
  expect(pictureOf('a.png.hq.jpg')).toBe('a.png')
  expect(pictureOf('a.png.preview.webp')).toBe('a.png')
  expect(pictureOf('a.png')).toBe('a.png')
})

test('a picture you add keeps its name, and a taken name gets a number', () => {
  const d = tmp()
  expect(freeName(d, 'My Photo.png')).toBe('my-photo.png')
  writeFileSync(join(d, 'my-photo.png'), 'x')
  expect(freeName(d, 'My Photo.png')).toBe('my-photo-2.png')
})

test('files an earlier version saved under hashes are renamed once, and the old names still resolve', () => {
  const d = tmp()
  const url = `${BASE}girl-ship-alien.png`
  const sum = sha(url)
  const learnedSum = sha('https://gone.example/main/not-listed-any-more.png')
  for (const f of [
    `${sum}.png`,
    `lib_${sum}.webp`,
    `thumb_${sum}.jpg`,
    `hq_${sum}.jpg`,
    `${learnedSum}.png`,
    '1700000000000-my_photo.png',
    'hq_1700000000000-my_photo.png.jpg',
  ])
    writeFileSync(join(d, f), f)
  const done = migrate({ dir: d, urls: [url], names: { [learnedSum]: 'Not listed any more' } })
  expect(done.moved).toBe(7)
  expect(
    readdirSync(d)
      .filter((f) => f !== 'legacy.json')
      .sort(),
  ).toEqual(
    [
      'girl-ship-alien.png',
      'girl-ship-alien.png.hq.jpg',
      'girl-ship-alien.png.preview.webp',
      'girl-ship-alien.png.thumb.jpg',
      'my-photo.png',
      'my-photo.png.hq.jpg',
      'not-listed-any-more.png',
    ].sort(),
  )
  expect(readFileSync(join(d, 'girl-ship-alien.png'), 'utf8')).toBe(`${sum}.png`) // the bytes are the same ones
  expect(currentName(d, `${sum}.png`)).toBe('girl-ship-alien.png') // a setting that still says the hash finds the picture
  expect(currentName(d, 'girl-ship-alien.png')).toBe('girl-ship-alien.png')
  expect(migrate({ dir: d, urls: [url], names: {} }).moved).toBe(0) // nothing is moved twice
})

test('a name that is already taken is never overwritten', () => {
  const d = tmp()
  const url = `${BASE}taken.png`
  writeFileSync(join(d, `${sha(url)}.png`), 'old')
  writeFileSync(join(d, 'taken.png'), 'new')
  expect(migrate({ dir: d, urls: [url] }).moved).toBe(0)
  expect(readFileSync(join(d, 'taken.png'), 'utf8')).toBe('new')
  expect(existsSync(join(d, `${sha(url)}.png`))).toBe(true)
})
