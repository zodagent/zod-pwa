import { describe, expect, test } from 'bun:test'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'
import { createZodTools, isZodTool, libraryTools, ZOD_TOOLS } from '../../src/client/runtime/browser-hub/zod-tools.js'

describe('Zod PWA tools moved to daemon-only', () => {
  test('no client-side zod tools are exposed', () => {
    expect(ZOD_TOOLS).toEqual([])
    expect(isZodTool('zod_status')).toBe(false)
    expect(isZodTool('memory_recall')).toBe(false)
  })

  test('compat runner reports unavailable', async () => {
    const run = createZodTools({ files: createFileStore(memoryAdapter()) })
    expect(await run('zod_status', {})).toEqual([false, 'not available'])
  })

  test('library tools are still built for skills and agents', () => {
    const tools = libraryTools([{ name: 'review', description: 'review code' }], [])
    expect(tools).toHaveLength(1)
    expect(tools[0].function.name).toBe('skill_use')
  })
})
