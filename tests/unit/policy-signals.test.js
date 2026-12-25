import { describe, expect, test } from 'bun:test'
import { createBrowserHub } from '../../src/client/runtime/browser-hub/index.js'
import { STEP_SLOTS } from '../../src/client/runtime/browser-hub/policy-state.js'
import { createFileStore, memoryAdapter } from '../../src/client/runtime/browser-hub/store.js'

// The real signals behind mapping version 2, through a whole hub (mock decision model, mock chat model): a provider that says "slow down", and a plan whose parts finish.
const no = { type: 'noul', noul: 0 }
const yes = { type: 'noul', noul: 1 }
const calm = { done: no, more_to_do: yes, needs_person: no, can_continue: yes, stuck: no }
const choose = (choice) => ({ ...calm, next: { type: 'choice', choice, probabilities: { [choice]: 0.95 } } })
const finished = {
  ...calm,
  done: yes,
  more_to_do: no,
  next: { type: 'choice', choice: 'answer', probabilities: { answer: 0.95 } },
}
const idx = (n) => STEP_SLOTS.indexOf(n)

function world({ decide, chat }) {
  const hub = createBrowserHub({
    files: createFileStore(memoryAdapter()),
    retryMs: 1,
    fetchImpl: async (url, init = {}) => {
      const u = String(url)
      if (u.endsWith('/decisions')) return Response.json({ answers: decide(JSON.parse(init.body)) })
      if (u.endsWith('/models')) return Response.json({ data: [{ id: 'm', context_length: 32000 }] })
      const text = chat(JSON.parse(init.body))
      if (text instanceof Response) return text
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: [DONE]\n\n`, {
        status: 200,
      })
    },
  })
  return {
    hub,
    async start(prompt) {
      const settings = {
        llmBaseUrl: 'https://p.test/v1',
        llmModel: 'm',
        llmApiKey: 'k-key-key-key-key',
        decisionModel: 'd1',
        decisionBaseUrl: 'https://d.test/v1',
        decisionApiKey: 'd-key-d-key-d-key',
        yolo: true,
      }
      await hub.handle('POST', '/api/state', '', JSON.stringify({ settings }))
      await hub.handle('POST', '/api/chat', '', JSON.stringify({ runId: 'p1', prompt }))
      for (let i = 0; i < 600 && hub.runner.running().length; i++) await new Promise((r) => setTimeout(r, 10))
      return JSON.parse((await hub.files.read('traces/rows.json')) || '[]').filter((r) => r.k === 'cycle')
    },
  }
}

describe('the real signals behind mapping version 2', () => {
  test('a provider that says "slow down" shows up in the next note, as a count and in the vitals', async () => {
    let answered = 0
    let drafted = 0
    const w = world({
      decide: (b) => {
        if (!b.questions.next) return { part: { type: 'choice', choice: 'all', probabilities: { x: 1 } } }
        answered += 1
        return answered === 1 ? choose('agent_result') : finished
      },
      // the chat model drafts the tool's arguments: its first answer is a 429, then it works
      chat: (b) => (b.tools?.length && !drafted++ ? new Response('busy', { status: 429 }) : '{"id":"x"}'),
    })
    const rows = await w.start('look something up')
    const next = rows.find((r) => r.step === 1)
    expect(next.lim).toBe(1)
    expect(next[`s${idx('limited')}`]).toBe(0.5)
    expect(rows.find((r) => r.step === 0).lim).toBe(0) // before the slow-down there was none
    expect(rows.every((r) => r.map === 2)).toBe(true)
  })

  test('a plan whose parts all finish is evidence for the next note, and the note says a plan has run', async () => {
    const plan = JSON.stringify({
      parts: [
        { task: 'check status', after: [] },
        { task: 'list chats', after: [] },
      ],
      checks: ['check status', 'list chats'],
    })
    const w = world({
      decide: (b) => {
        if (!b.questions.next) {
          const keys = Object.keys(b.questions)
          if (keys.some((k) => /^[dcptra]\d/.test(k)))
            return Object.fromEntries(keys.map((k) => [k, { type: 'noul', noul: 1 }]))
          return { part: { type: 'choice', choice: 'all', probabilities: { all: 1 } } }
        }
        const st = JSON.parse(b.state)
        if (String(st.objective).includes('Your part:')) return st.last ? finished : choose('zod_status')
        return (st.history || []).some((h) => /^part \d/.test(h.gist)) ? finished : choose('plan')
      },
      chat: (b) => (String(b.messages?.[0]?.content).includes('Split the job') ? plan : 'ok'),
    })
    const rows = await w.start('do these two things')
    const outer = rows.filter((r) => r.depth === 0).sort((a, b) => a.step - b.step)
    expect(outer.length).toBeGreaterThanOrEqual(2)
    expect(outer[0].pk).toBe(0) // before the plan: none
    expect(outer[0][`s${idx('evidence')}`]).toBe(0)
    const after = outer.at(-1)
    expect(after.pk).toBe(1)
    expect(after.pd).toBe(1)
    expect(after[`s${idx('evidence')}`]).toBe(1)
    expect(after[`s${idx('progress')}`]).toBe(1)
  })
})
