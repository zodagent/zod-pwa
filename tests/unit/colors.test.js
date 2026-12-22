// The colours of a phrase from a decisions model: one typed choice question with the named colours as options, answered with a probability each.
import { expect, test } from 'bun:test'
import { colorsAnswer, colourQuestion, colourStripes } from '../../src/server/agent/colors.js'
import { COLOURS } from '../../src/shared/colour-names.js'

const ask = (words) => new Request(`http://x/api/colors?words=${encodeURIComponent(words)}`)

test('the request asks the colours, dark or light, and the main, second and accent colour, with the phrase as the state', () => {
  const q = colourQuestion('neon tokyo', 'typesafe/jev')
  expect(q.model).toBe('typesafe/jev')
  expect(JSON.parse(q.state)).toEqual({ phrase: 'neon tokyo' })
  expect(Object.keys(q.questions)).toEqual(['colour', 'mode', 'main', 'second', 'accent'])
  expect(q.questions.colour.type).toBe('choice')
  expect(Object.keys(q.questions.colour.criteria)).toEqual(COLOURS.map((c) => c[0]))
  expect(Object.keys(q.questions.mode.criteria)).toEqual(['dark', 'light'])
  expect(Object.keys(q.questions.main.criteria)).toEqual(COLOURS.map((c) => c[0]))
  expect(q.questions.colour.instructions).toContain('Which of these colours does this phrase evoke?')
})

test('probabilities become stripes: likeliest first, adding up to one, unknown names dropped', () => {
  const s = colourStripes({ probabilities: { pink: 0.2, teal: 0.5, black: 0.2, nonsense: 0.9, green: 0 } })
  expect(s.map((r) => r.name)).toEqual(
    ['teal', 'pink', 'black']
      .sort((a, b) => (a === 'teal' ? -1 : b === 'teal' ? 1 : 0))
      .slice(0, 1)
      .concat(s.slice(1).map((r) => r.name)),
  )
  expect(s[0].name).toBe('teal')
  expect(Math.round(s.reduce((a, r) => a + r.p, 0) * 1000)).toBe(1000)
  expect(colourStripes(null)).toEqual([])
})

test('it asks the decisions endpoint with the saved key and returns the stripes', async () => {
  let seen
  const server = Bun.serve({
    port: 0,
    async fetch(req) {
      const u = new URL(req.url)
      if (u.pathname.endsWith('/decisions')) {
        seen = { auth: req.headers.get('authorization'), body: await req.json() }
        return Response.json({
          answers: {
            colour: { type: 'choice', choice: 'teal', probabilities: { teal: 0.6, pink: 0.3, black: 0.1 } },
            mode: { type: 'choice', choice: 'light' },
            main: { type: 'choice', choice: 'pink' },
            second: { type: 'choice', choice: 'teal' },
            accent: { type: 'choice', choice: 'not-a-colour' },
          },
        })
      }
      return new Response('no', { status: 404 })
    },
  })
  try {
    const settings = {
      llmBaseUrl: `http://127.0.0.1:${server.port}/v1`,
      llmModel: 'typesafe/jev',
      llmApiKey: 'sk-test-key',
      decisionApi: 'decisions',
    }
    const r = await colorsAnswer(ask('neon tokyo'), settings)
    expect(r.ok).toBe(true)
    expect(r.model).toBe('typesafe/jev')
    expect(r.stripes.map((s) => s.name)).toEqual(['teal', 'pink', 'black'])
    expect(r.mode).toBe('light')
    expect(r.roles).toEqual({ main: 'pink', second: 'teal', accent: '' }) // a name that is not one of the colours is dropped
    expect(seen.auth).toBe('Bearer sk-test-key')
    expect(JSON.parse(seen.body.state).phrase).toBe('neon tokyo')
  } finally {
    server.stop(true)
  }
})

test('it says what is wrong instead of guessing: no words, a chat-only model', async () => {
  expect((await colorsAnswer(ask(''), {})).ok).toBe(false)
  const r = await colorsAnswer(ask('calm sea'), {
    llmBaseUrl: 'http://127.0.0.1:9/v1',
    llmModel: 'some/chat',
    decisionApi: 'chat',
  })
  expect(r.ok).toBe(false)
  expect(r.error).toContain('Decisions API')
})

test('a picture is asked about too: its colours and their shares are the state', () => {
  const q = colourQuestion('my wallpaper', 'typesafe/jev', 'blue 40%, sky 25%, white 15%')
  expect(JSON.parse(q.state)).toEqual({ picture: 'blue 40%, sky 25%, white 15%', phrase: 'my wallpaper' })
  expect(q.questions.colour.instructions).toContain('Which of these colours does this picture evoke?')
  expect(q.questions.colour.type).toBe('choice')
})
