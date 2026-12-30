// Plans that worked, kept as files (plans/<id>.json) and used again for the same job. After a plan finished with every part done and every thing asked for shown
// done, it is saved with the request it came from. The next time a job is to be split, the saved requests that read most like it are put to the decision model as
// a yes/no question ("is this the same job, with the same things and names, so that its plan fits as it is?"), and only a clear yes (80%) reuses a plan:
// the chat-model request that writes a plan is saved, and so is its time. Anything else is planned fresh. Switch it off with planReuse: false.

const DIR = 'plans'
const CLEAR_YES = 0.8 // the decision model must be this sure that it is the same job
const KEEP = 30
const words = (s) =>
  new Set(
    String(s)
      .toLowerCase()
      .match(/[\p{L}\p{N}]{3,}/gu) || [],
  )
const alike = (a, b) => {
  const [x, y] = [words(a), words(b)]
  let both = 0
  for (const w of x) if (y.has(w)) both++
  return both / Math.max(1, x.size + y.size - both)
}
const idOf = (request) => {
  let h = 5381
  for (const c of String(request).toLowerCase().replace(/\s+/g, ' ').trim()) h = (h * 33 + c.charCodeAt(0)) >>> 0
  return h.toString(36)
}

export function createPlans({ files, getSettings }) {
  async function all() {
    const out = []
    for (const e of await files.list(DIR)) {
      if (e.dir || !e.name.endsWith('.json')) continue
      try {
        const p = JSON.parse((await files.read(`${DIR}/${e.name}`)) || '')
        if (p?.id && Array.isArray(p.nodes)) out.push(p)
      } catch {}
    }
    return out
  }

  /** { id, nodes, checks, uses } for a saved plan that is the same job as `request`, or null. */
  async function find(request, decider, signal) {
    if (getSettings().planReuse === false) return null
    const saved = await all()
    // The very same request, word for word (as the id sees it), is the same job: no question to the decision model is needed to know that.
    const exact = saved.find((p) => p.id === idOf(request))
    if (exact) {
      return exact
    }
    if (!decider?.judge) return null
    const near = saved
      .map((p) => [p, alike(request, p.request)])
      .filter(([, s]) => s >= 0.35)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([p]) => p)
    if (!near.length) return null
    const questions = Object.fromEntries(
      near.map((_p, i) => [
        `p${i}`,
        `Is the new request asking for exactly the same job as saved request ${i + 1}: the same things to do, with the same names and details, so that its plan fits as it is?`,
      ]),
    )
    const p = await decider.judge(
      questions,
      { newRequest: String(request).slice(0, 400), saved: near.map((s, i) => `${i + 1}. ${s.request.slice(0, 400)}`) },
      signal,
    )
    if (!p) return null
    const best = near.map((s, i) => [s, p[`p${i}`] ?? 0]).sort((a, b) => b[1] - a[1])[0]
    return best[1] >= CLEAR_YES ? best[0] : null
  }

  /** Keeps the plan that worked (its parts without their results) under the request that asked for it. */
  async function remember(request, nodes, checks) {
    const id = idOf(request)
    const old = JSON.parse((await files.read(`${DIR}/${id}.json`)) || 'null')
    await files.write(
      `${DIR}/${id}.json`,
      JSON.stringify({
        id,
        request: String(request).slice(0, 600),
        nodes: nodes.map((n) => ({ task: n.task, after: [...n.after] })),
        checks,
        uses: old?.uses || 0,
        at: Date.now(),
      }),
    )
    const list = (await all()).sort((a, b) => b.at - a.at)
    for (const extra of list.slice(KEEP)) await files.remove(`${DIR}/${extra.id}.json`)
  }

  async function used(id) {
    const p = JSON.parse((await files.read(`${DIR}/${id}.json`)) || 'null')
    if (p) await files.write(`${DIR}/${id}.json`, JSON.stringify({ ...p, uses: (p.uses || 0) + 1 }))
  }

  return { find, remember, used }
}
