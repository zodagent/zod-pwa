// Tool-choice evaluation against a real model (opt-in: never part of `bun test`, it makes model calls).
//   bun tests/bench/decision/tools.mjs --endpoint https://openrouter.ai/api/v1 --model <name> --key K [--n 10] [--out report.json]
//   --n      how many phrasings to ask (the first n of tests/bench/decision/phrasings.js; default 10: a few cheap calls, the default model rate-limits)
//   --list   print the capabilities the model would be shown and stop (no model call)
// The model sees the capability list as Zod shows it (id and summary) and answers with one id; a phrasing passes when the id is one it lists.
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PHRASINGS } from './phrasings.js'

const arg = (k) => {
  const i = process.argv.indexOf(`--${k}`)
  return i > 0 ? process.argv[i + 1] : undefined
}
process.env.ZOD_DATA_DIR = join(mkdtempSync(join(tmpdir(), 'zod-toolchoice-')), 'data') // a throwaway folder: nothing of the person's is opened
const { registry } = await import('../../../src/server/capability/bridge.js')
const { ensureCapabilities } = await import('../../../src/server/schedules/capabilities.js')
await ensureCapabilities()
const caps = registry.list().map((c) => `${c.id}: ${c.summary}`)
if (process.argv.includes('--list')) {
  console.log(caps.join('\n'))
  process.exit(0)
}
const endpoint = arg('endpoint') || 'http://127.0.0.1:11434/v1'
const key = arg('key') || process.env.OPENROUTER_API_KEY || ''
const model = arg('model')
if (!model) {
  console.error('say which model: --model <name> (and --endpoint, --key)')
  process.exit(2)
}
const n = Math.max(1, Math.min(PHRASINGS.length, Number(arg('n')) || 10))
const system = `You are the tool chooser of an app. Reply with ONLY the id of the one capability that does what the person asks, nothing else.\n\n${caps.join('\n')}`
const rows = []
for (const p of PHRASINGS.slice(0, n)) {
  let said = ''
  try {
    const r = await fetch(`${endpoint.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: p.say },
        ],
      }),
    })
    said = String((await r.json())?.choices?.[0]?.message?.content || '').trim()
  } catch (e) {
    said = `error: ${String(e?.message || e)}`
  }
  const id = (said.match(/[a-z]+[._][a-z_]+/) || [''])[0]
  const ok = p.expect.includes(id)
  rows.push({ say: p.say, expect: p.expect, chose: id || said.slice(0, 60), ok })
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${p.say}  ->  ${id || said.slice(0, 60)}${ok ? '' : `   (wanted ${p.expect.join(' or ')})`}`,
  )
}
const good = rows.filter((r) => r.ok).length
console.log(
  `\n${good}/${rows.length} chose a right capability (${Math.round((100 * good) / rows.length)}%) with ${model}`,
)
if (arg('out')) writeFileSync(arg('out'), JSON.stringify({ model, at: new Date().toISOString(), rows }, null, 1))
