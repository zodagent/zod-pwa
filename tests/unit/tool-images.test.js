import { afterAll, beforeAll, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { fromMarkdown, toMarkdown } from '../../src/shared/chat-markdown.js'

const dir = mkdtempSync(join(tmpdir(), 'zod-toolimg-'))
const was = { ZOD_DATA_DIR: process.env.ZOD_DATA_DIR, ZOD_AGENT_DB: process.env.ZOD_AGENT_DB }
process.env.ZOD_DATA_DIR = join(dir, 'data')
process.env.ZOD_AGENT_DB = join(dir, 'agent')
let T
let files
beforeAll(async () => {
  T = await import('../../src/server/agent/tool-images.js')
  files = await import('../../src/server/agent/files.js')
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const picture = (w, h) =>
  sharp({ create: { width: w, height: h, channels: 3, background: '#336699' } })
    .png()
    .toBuffer()

test('the first picture in a tool result is found, text parts are ignored', async () => {
  const png = await picture(40, 30)
  const found = T.imageIn([
    { type: 'text', text: 'hi' },
    { type: 'image', data: png.toString('base64'), mimeType: 'image/png' },
  ])
  expect(found.type).toBe('image/png')
  expect(found.bytes.equals(png)).toBe(true)
  expect(T.imageIn([{ type: 'text', text: 'no picture' }])).toBeNull()
  expect(T.imageIn(undefined)).toBeNull()
  expect(T.imageIn([{ type: 'image', data: 'x' }])).toBeNull()
})

test('a screenshot is kept as a file the chat can show, shrunk to a screen-sized width', async () => {
  const big = await picture(3000, 1000)
  const kept = await T.keepToolImage(
    [{ type: 'image', data: big.toString('base64'), mimeType: 'image/png' }],
    'Look at the screen',
  )
  expect(kept.url).toMatch(/^\/api\/attachments\/[a-f0-9]{16}$/)
  expect(kept.name).toMatch(/^look-at-the-screen-\d{4}-\d\d-\d\dt\d\d-\d\d-\d\d\.jpg$/i)
  const rec = files.getFile(kept.url.split('/').pop())
  expect(rec.by).toBe('agent')
  const saved = await sharp(readFileSync(rec.path)).metadata()
  expect(saved.width).toBe(1280)
  expect(await T.keepToolImage([{ type: 'text', text: 'nothing' }])).toBeNull()
})

test('the chat file keeps the picture of a tool run, and reads it back', () => {
  const run = {
    id: 'c1',
    title: 'Screens',
    messages: [
      { role: 'user', text: 'look' },
      {
        role: 'assistant',
        text: 'Done.',
        toolRuns: [
          {
            id: 't1',
            name: 'Look at the screen',
            status: 'success',
            result: 'Looked at your screen',
            image: { url: '/api/attachments/0123456789abcdef', name: 'look at the screen.jpg' },
          },
          { id: 't2', name: 'Click', status: 'success', result: 'Clicked at 1, 2' },
        ],
      },
    ],
  }
  const text = toMarkdown(run)
  expect(text).toContain('⟦image /api/attachments/0123456789abcdef look_at_the_screen.jpg⟧')
  const back = fromMarkdown(text).messages[1].toolRuns
  expect(back[0]).toMatchObject({
    id: 't1',
    status: 'success',
    result: 'Looked at your screen',
    image: { url: '/api/attachments/0123456789abcdef', name: 'look at the screen.jpg' },
  })
  expect(back[1].image).toBeUndefined()
  expect(back[1].result).toBe('Clicked at 1, 2')
})

test('a tool that ends with a picture makes a second tool_end event carrying the picture, after the first', async () => {
  const { createPainter } = await import('../../src/server/agent/paint.js')
  const events = []
  const paint = createPainter({ runId: 'r1', emit: (e) => events.push(e), model: 'm' })
  paint.toolStart('t1', 'Look at the screen', { tool: 'computer_screenshot' })
  const png = await picture(100, 60)
  paint.toolEnd('t1', true, 'Looked at your screen', 40, 'detail', [
    { type: 'image', data: png.toString('base64'), mimeType: 'image/png' },
  ])
  for (let i = 0; i < 100 && !events.some((e) => e.patch?.image); i++) await new Promise((r) => setTimeout(r, 20))
  const ends = events.filter((e) => e.kind === 'tool_end')
  expect(ends[0].patch).toMatchObject({ status: 'success', result: 'Looked at your screen' })
  expect(ends[0].patch.image).toBeUndefined() // the result is not held up by saving the picture
  expect(ends[1].rid).toBe('t1')
  expect(ends[1].patch.image.url).toMatch(/^\/api\/attachments\//)
  expect(ends[1].patch.image.name).toMatch(/^look-at-the-screen-/)
  // a failed tool, or one with no picture, leaves nothing behind
  const none = []
  const p2 = createPainter({ runId: 'r2', emit: (e) => none.push(e), model: 'm' })
  p2.toolStart('t2', 'Click', {})
  p2.toolEnd('t2', true, 'ok', 5, '', [{ type: 'text', text: 'ok' }])
  await new Promise((r) => setTimeout(r, 100))
  expect(none.filter((e) => e.kind === 'tool_end')).toHaveLength(1)
})

afterAll(() => {
  for (const [k, v] of [
    ['ZOD_DATA_DIR', was.ZOD_DATA_DIR],
    ['ZOD_AGENT_DB', was.ZOD_AGENT_DB],
  ]) {
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
})
