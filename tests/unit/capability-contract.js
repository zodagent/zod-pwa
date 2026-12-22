import { hintsOf, toJsonSchema } from '../../src/shared/capability/kernel.js'

export const toMcp = (cap) => ({
  name: cap.id,
  description: cap.summary,
  inputSchema: toJsonSchema(cap.input),
  annotations: hintsOf(cap),
})

const words = (s) =>
  new Set(
    String(s)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2),
  )

export const overlapLint = (reg, { similar = 0.6 } = {}) => {
  const list = reg.list()
  const ws = list.map((c) => words(c.summary))
  const out = []
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      let both = 0
      for (const w of ws[i]) if (ws[j].has(w)) both++
      const union = ws[i].size + ws[j].size - both
      const score = union ? both / union : 0
      if (score >= similar)
        out.push({
          id: list[i].id,
          level: 'warn',
          message: `says almost what ${list[j].id} says (${Math.round(score * 100)}% the same words): a model will confuse them`,
        })
    }
  return out
}
