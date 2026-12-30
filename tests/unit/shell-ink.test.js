import { describe, expect, test } from 'bun:test'
import { shellTokens } from '../../src/client/three/canvas/shellInk.js'

const kinds = (line, q = '') =>
  shellTokens(line, q)
    .parts.filter((p) => p.k !== 'plain' || p.t.trim())
    .map((p) => `${p.k}:${p.t}`)

describe('shell colours', () => {
  test('the command, its flags, strings and operators each have their kind', () => {
    expect(kinds("sed -i 's/a/b/' file.js && bun run test")).toEqual([
      'cmd:sed',
      'flag:-i',
      "str:'s/a/b/'",
      'plain:file.js',
      'op:&&',
      'cmd:bun',
      'plain:run',
      'plain:test',
    ])
  })
  test('a quote that runs on to the next line stays a string', () => {
    const first = shellTokens("cat <<'E' && echo \"a")
    expect(first.quote).toBe('"')
    expect(kinds('b" done', first.quote)).toEqual(['str:b"', 'plain:done'])
  })
})
