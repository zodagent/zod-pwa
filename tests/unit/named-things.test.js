import { describe, expect, test } from 'bun:test'
import { createDecider } from '../../src/client/runtime/browser-hub/decide.js'
import { namedThings, notYetUsed } from '../../src/client/runtime/browser-hub/named-things.js'

describe('what a request names', () => {
  test('addresses, paths and quoted text, in order, each once, without the punctuation around them', () => {
    expect(
      namedThings(
        'First read /tmp/a.txt, then open https://example.test/x?y=1 and search "zod report", then /tmp/a.txt again.',
      ),
    ).toEqual(['https://example.test/x?y=1', '/tmp/a.txt', 'zod report'])
    expect(namedThings('list ~/Downloads and ./src/main.js.')).toEqual(['~/Downloads', './src/main.js'])
    expect(namedThings('say hello')).toEqual([])
  })

  test('what no step has used yet', () => {
    const history = [{ gist: 'fs_read {"path":"/tmp/a.txt"} -> ok: hi' }]
    expect(notYetUsed('read /tmp/a.txt then list /tmp/dir', history)).toEqual(['/tmp/dir'])
    expect(notYetUsed('read /tmp/a.txt', history)).toEqual([])
  })
})

describe('a decision model that cannot extract text chooses among what the request names', () => {
  const tool = (name, properties, required) => ({
    type: 'function',
    function: { name, description: name, parameters: { type: 'object', properties, required } },
  })
  const fsList = tool('fs_list', { path: { type: 'string' } }, ['path'])
  const state = {
    objective: 'First read /tmp/a.txt, then list the files in /tmp/dir.',
    conversation: [],
    history: [],
    did: false,
    mode: 'ask first',
  }
  const calm = {
    done: { type: 'noul', noul: 0 },
    more_to_do: { type: 'noul', noul: 1 },
    needs_person: { type: 'noul', noul: 0 },
    can_continue: { type: 'noul', noul: 1 },
    stuck: { type: 'noul', noul: 0 },
  }

  function decider(pickPath) {
    const seen = []
    const d = createDecider({
      baseUrl: 'https://d.test/v1',
      model: 'only-choices',
      fetchImpl: async (_u, init) => {
        const body = JSON.parse(init.body)
        seen.push(body)
        const q = body.questions
        if (q.next)
          return Response.json({
            answers: { ...calm, next: { type: 'choice', choice: 'fs_list', probabilities: { fs_list: 0.95 } } },
          })
        if (Object.values(q).some((x) => String(x.type).startsWith('extract')))
          return new Response('{"error":{"message":"cannot answer extract_text"}}', { status: 400 })
        return Response.json({
          answers: { path: { type: 'choice', choice: pickPath, probabilities: { [pickPath]: 1 } } },
        })
      },
    })
    return { d, seen }
  }

  test('the path it chooses becomes the argument, and "none of these" leaves it for the chat model', async () => {
    const a = decider('/tmp/dir')
    const r = await a.d.decide(state, [fsList])
    expect(r).toMatchObject({ op: 'call', name: 'fs_list', args: { path: '/tmp/dir' }, missing: [] })
    const asked = a.seen.at(-1).questions.path
    expect(Object.keys(asked.criteria)).toEqual(['/tmp/a.txt', '/tmp/dir', '(none of these)'])
    const b = decider('(none of these)')
    const none = await b.d.decide(state, [fsList])
    expect(none).toMatchObject({ op: 'call', name: 'fs_list', missing: ['path'] })
  })
})

test('the second call of a tool is offered only what no step has used', async () => {
  const seen = []
  const d = createDecider({
    baseUrl: 'https://d.test/v1',
    model: 'only-choices-2',
    fetchImpl: async (_u, init) => {
      const body = JSON.parse(init.body)
      const q = body.questions
      if (q.next)
        return Response.json({
          answers: {
            done: { type: 'noul', noul: 0 },
            more_to_do: { type: 'noul', noul: 1 },
            needs_person: { type: 'noul', noul: 0 },
            can_continue: { type: 'noul', noul: 1 },
            stuck: { type: 'noul', noul: 0 },
            next: { type: 'choice', choice: 'fs_list', probabilities: { fs_list: 0.95 } },
          },
        })
      if (Object.values(q).some((x) => String(x.type).startsWith('extract'))) return new Response('{}', { status: 400 })
      seen.push(Object.keys(q.path.criteria))
      return Response.json({ answers: { path: { type: 'choice', choice: '/tmp/b', probabilities: { '/tmp/b': 1 } } } })
    },
  })
  const tool = {
    type: 'function',
    function: {
      name: 'fs_list',
      description: 'x',
      parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    },
  }
  await d.decide(
    {
      objective: 'list /tmp/a and /tmp/b',
      conversation: [],
      history: [{ gist: 'fs_list {"path":"/tmp/a"} -> ok: x' }],
      did: true,
      mode: 'ask first',
    },
    [tool],
  )
  expect(seen[0]).toEqual(['/tmp/b', '(none of these)'])
})
