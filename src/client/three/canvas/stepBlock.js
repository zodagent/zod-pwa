// The opened body of one step, by what the step is: a plan (its program), a command (a terminal), a file written or edited (a diff), an edit of Zod itself (old -> new),
// a batch or script (a line per sub-step), a web page or search (a one-line gist), or anything else (the result in a sentence). Each sits in the same frame
// (toolPlain.js: the model that caused it, the Details fold, the "How it was decided" fold). Returns { h, draw(x, y) }.

import { diffBlock } from './diffBlock.js'
import { changeOf } from './fileChanges.js'
import { batchBlock, commandBlock, planBlock } from './termBlock.js'
import { parseJson } from './toolBodies.js'
import { plainBody, resultBlock } from './toolPlain.js'
import { BATCH } from './toolWords.js'
import { zodChange } from './zodChanges.js'

/** @param {{ r: any, a: any, tv: any, bad: boolean, run: boolean, w: number, okey: string, id: string, decisions: any[], by: string }} c */
export function stepBlock(c) {
  const { r, a, tv, bad, run, w, okey, id } = c,
    name = String(r.args?.tool || r.name || '').toLowerCase(),
    img = r.image?.url || (typeof r.image === 'string' ? r.image : ''),
    raw0 = bad ? r.detail || r.error || r.result || 'The call failed.' : run ? '' : r.detail || r.result,
    raw =
      img && !String(raw0 || '').includes(img)
        ? `${raw0 || ''}

[screenshot] ${img}`.trim()
        : raw0,
    parsed = parseJson(raw),
    key = `${okey}|all`,
    o = { r, a, bad, run, w, okey, id, raw, parsed, decisions: c.decisions, by: c.by },
    ch = changeOf(r),
    zc = zodChange(name, a, r.result),
    failedFirst = () => (bad ? [resultBlock(o)] : []) // a step that failed says why before it shows what it tried
  if (tv.kind === 'plan')
    return plainBody({ ...o, lead: [planBlock({ a: r.args, raw, bad, run, w, key, id })], noDetails: true })
  if (tv.kind === 'command') {
    const cmd = String((a && (a.command || a.cmd || a.script)) || '')
    return plainBody({
      ...o,
      lead: [commandBlock({ cmd, raw: bad ? raw : r.result, parsed, bad, run, w, key, id })],
      noDetails: true,
    })
  }
  if (ch?.rows.length && ['created', 'wrote', 'edited'].includes(ch.status))
    return plainBody({
      ...o,
      lead: [...failedFirst(), diffBlock({ rows: ch.rows, path: ch.path, add: ch.add, del: ch.del, w, key, id })],
      noDetails: true,
    })
  if (zc)
    return plainBody({
      ...o,
      lead: [...failedFirst(), diffBlock({ rows: zc.rows, title: zc.title, add: zc.add, del: zc.del, w, key, id })],
    })
  if (BATCH.test(name)) {
    const list = batchBlock({ name, a, parsed, w })
    return plainBody({ ...o, lead: list ? [...failedFirst(), list] : undefined, json: true })
  }
  // any other call, the way a terminal shows it: "$ tool arguments" with a copy button, its state in a word, and what came back under it
  const given = a && Object.keys(a).length ? JSON.stringify(a) : ''
  return plainBody({
    ...o,
    lead: [commandBlock({ cmd: `${name || 'call'} ${given}`.trim(), raw, parsed, bad, run, w, key, id, image: img })],
    noDetails: true,
  })
}
