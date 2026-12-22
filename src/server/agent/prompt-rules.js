import { PROMPT } from '../../zod/zod.js'

// The governing prompt is zod.js's own (PROMPT): one copy of what the model is told Zod is, here under the name the harness and MCP use.
export const PROGRAM_FIRST_PROMPT = PROMPT

export const runRules = ({ source, attended, readOnly, tools, planMode }) => {
  const rules = []
  if (!attended)
    rules.push(
      'This run is unattended: nobody can answer an approval. Use only actions already authorized for this source; report any blocked action.',
    )
  if (readOnly)
    rules.push('This run is read-only: do not change data, files, settings, applications, or external systems.')
  if (planMode) rules.push('Plan mode is on: inspect and reason, but do not execute changes.')
  if (tools?.length) rules.push('Only the tools granted to this run may be used.')
  return rules.length ? `[Server-enforced run policy: ${source}]\n${rules.map((r) => `- ${r}`).join('\n')}` : ''
}
