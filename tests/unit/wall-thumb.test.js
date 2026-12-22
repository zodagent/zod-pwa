// A wallpaper preview that fails once is tried again (the local copy, then the picture itself, then both once more) before its tile gives up, and a
// tile that gives up names the picture instead of saying "Failed".
import { describe, expect, test } from 'bun:test'
import { thumbBitmap, thumbLabel } from '../../src/client/three/canvas/wallThumb.js'

const noWait = { sleep: async () => {} }

describe('thumbBitmap', () => {
  test('the local preview is used first, and the picture itself when it fails', async () => {
    const asked = []
    const got = await thumbBitmap(
      ['file:///preview.webp', 'https://x/a.jpg'],
      async (u) => {
        asked.push(u)
        if (u.startsWith('file')) throw new Error('HTTP 404')
        return { width: 420 }
      },
      noWait,
    )
    expect(got).toEqual({ width: 420 })
    expect(asked).toEqual(['file:///preview.webp', 'https://x/a.jpg'])
  })

  test('a failure that passes is tried again after a pause', async () => {
    let n = 0
    const waits = []
    const got = await thumbBitmap(
      [undefined, 'https://x/a.jpg'],
      async () => {
        if (++n === 1) throw new Error('HTTP 429')
        return 'ok'
      },
      { sleep: async (ms) => waits.push(ms) },
    )
    expect(got).toBe('ok')
    expect(waits).toEqual([1200])
  })

  test('after the second round it gives up with the last error, and asks each address twice at most', async () => {
    let n = 0
    await expect(
      thumbBitmap(
        ['a', 'a', 'b'],
        async () => {
          n++
          throw new Error('decode failed')
        },
        noWait,
      ),
    ).rejects.toThrow('decode failed')
    expect(n).toBe(4) // two distinct addresses, two rounds
  })
})

describe('thumbLabel', () => {
  test('a tile that could not load names the picture', () => {
    expect(thumbLabel('https://raw.githubusercontent.com/x/storage/main/Misty_Forest-4k.jpg?x=1')).toBe(
      'Misty Forest 4k',
    )
    expect(thumbLabel('./wallpapers/dark%20ridge.png')).toBe('dark ridge')
    expect(thumbLabel('')).toBe('Could not load')
    expect(thumbLabel(`https://x/${'long-name-'.repeat(10)}.jpg`).length).toBeLessThanOrEqual(26)
  })
})
