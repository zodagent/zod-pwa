// The world of the hub-host tests: a hub on a temp folder (the daemon's sidecar, minus the HTTP), a daemon that answers its MCP endpoint, a decision model that answers by script,
// and a caller whose model is a function. No network, no credit.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHubHost } from '../../src/client/runtime/hub-host/host.js'

const no = { type: 'noul', noul: 0 }
const yes = { type: 'noul', noul: 1 }
export const calm = { done: no, more_to_do: yes, needs_person: no, can_continue: yes, stuck: no }
/** The decision model picks one tool (or `finish`), with the arguments it read off the request when `args` is given. */
export const choose = (name) =>
  name === 'finish'
    ? { ...calm, next: { type: 'choice', choice: 'finish' }, done: yes, more_to_do: no, unverified_done: no }
    : { ...calm, next: { type: 'choice', choice: name, probabilities: { [name]: 0.95 } }, }

/**
 * A decision model that plays a list of steps: [{ tool, args }] then finish. It answers the "which step" question in order, and the "what are the arguments" question with the
 * current step's args (text it read off the request), the way the real one does in a second request.
 */
export function steps(list) {
  let at = -1
  return (body) => {
    if (body.questions?.next) {
      at++
      const s = list[at]
      return s ? choose(s.tool) : choose('finish')
    }
    return Object.fromEntries(Object.entries(list[at]?.args || {}).map(([k, v]) => [k, { type: 'string', value: v }]))
  }
}

export const TOOLS = [
  { name: 'browser_tabs', description: 'tabs', inputSchema: { type: 'object', properties: {} } },
  { name: 'fs_read', description: 'read a file', inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
  { name: 'shell_run', description: 'run a command', inputSchema: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } },
  { name: 'browser_screenshot', description: 'a picture of the tab', inputSchema: { type: 'object', properties: {} } },
  { name: 'zod_start', description: 'the hub door', inputSchema: { type: 'object', properties: {} } },
]

/** `decide(body, n)` answers the decision model (null: none is set); `daemon` records the tool calls it got. */
export function hostWorld({ decide = null, window = false, settings = {}, waitMs = 400, notify = undefined } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'zod-hub-'))
  const dir = join(root, 'hub')
  mkdirSync(join(dir, 'files', 'workspace'), { recursive: true })
  const st = decide
    ? { decisionModel: 'jev/1', decisionBaseUrl: 'https://d.test/v1', decisionApiKey: 'd-key-d-key-d-key', ...settings }
    : settings
  writeFileSync(join(dir, 'files', 'workspace', 'settings.json'), JSON.stringify(st))
  writeFileSync(join(dir, 'secrets.json'), JSON.stringify({ decisionApiKey: 'd-key-d-key-d-key' }))
  const log = { decisions: [], tools: [] }
  const reply = (t) => Response.json({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: t }] } })
  const fetchImpl = async (url, init = {}) => {
    const u = new URL(String(url))
    const body = init.body ? JSON.parse(init.body) : {}
    if (u.origin === 'https://d.test') {
      log.decisions.push(body)
      return Response.json({ answers: decide(body, log.decisions.length) })
    }
    if (u.origin !== 'http://127.0.0.1:8785') throw new TypeError('Failed to fetch')
    if (u.pathname === '/mcp') {
      if (body.method === 'tools/list') return Response.json({ jsonrpc: '2.0', id: 1, result: { tools: TOOLS } })
      log.tools.push([body.params.name, body.params.arguments])
      if (body.params.name === 'browser_screenshot')
        return Response.json({
          jsonrpc: '2.0',
          id: 1,
          result: { content: [{ type: 'text', text: 'The page:' }, { type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' }] },
        })
      if (body.params.name === 'fs_read') return reply(`contents of ${body.params.arguments.path}`)
      if (body.params.name === 'shell_run') return reply('done')
      return reply('[{"id":1,"title":"Zod"}]')
    }
    return new Response('', { status: 404 })
  }
  const host = createHubHost({
    dir: join(dir, 'files'),
    secretsFile: join(dir, 'secrets.json'),
    daemon: { url: 'http://127.0.0.1:8785', token: 'daemon-token-daemon-token-daemon' },
    fetchImpl,
    waitMs,
    notify,
  })
  const events = []
  const stop = window ? host.listen((t) => events.push(JSON.parse(t))) : () => {}
  return {
    host,
    log,
    events,
    root,
    dir,
    owner: { kind: 'owner' },
    mcp: (session = 'mcp-aaa') => ({ kind: 'mcp', session, client: 'test-client' }),
    step: (caller, step, body) => host.call({ op: 'step', step, body, caller }).then((r) => r.json),
    close: () => {
      stop()
      rmSync(root, { recursive: true, force: true })
    },
  }
}
