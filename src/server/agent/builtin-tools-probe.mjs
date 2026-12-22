// Run in a process of its own (tool-policy.js asks for it once): what tools do Zod's own parts have, so every permission can be seen?
// Prints one JSON line: { "<part id>": [{ name, description, replay }] }.
const PARTS = ['library', 'schedules', 'flows', 'connectors', 'events', 'learn', 'gateway']

const stub = new Proxy(
  { thread: 'probe', changed() {}, id: 'probe' },
  { get: (t, k) => (k in t ? t[k] : typeof k === 'string' ? () => undefined : undefined) },
)
const out = {}
for (const id of PARTS) {
  try {
    const hooks = (await import(`../${id}/server.js`)).default.setup(stub) || {}
    const tools = typeof hooks.agent === 'function' ? hooks.agent({}) : []
    out[id] = (tools || []).map((t) => ({ name: t.name, description: t.description, replay: t.replay }))
  } catch {
    /* an app whose tools need the running app is listed once it runs */
  }
}
console.log(`@@tools ${JSON.stringify(out)}`)
process.exit(0)
