// With a model linked, a chat gets a short name of its own after the first answer ("Late orders"), instead of keeping the question.

import { isDefaultTitle, titleFromPrompt } from '../../shared/text/chat-title.js'
import { getRun, updateRun } from '../chat/chat-files.js'
import { completeText } from './complete.js'
import { agentConfig } from './provider.js'

const clean = (t) =>
  String(t || '')
    .split('\n')[0]
    .replace(/^["'`*#\s]+|["'`*.\s]+$/g, '')
    .replace(/\s+/g, ' ')
// at most 50 characters, cut at a word
const short = (t) => (t.length <= 50 ? t : t.slice(0, 50).replace(/\s+\S*$/, ''))

// Renames the chat when its title is still the default or just the question. Never throws: a chat without a fancy name is fine.
export async function nameChat({ runId, prompt, answer, settings, rename, authority }) {
  try {
    if (!agentConfig(settings).ready || !String(answer || '').trim()) return null
    const run = getRun(runId)
    if (!run || !(isDefaultTitle(run.title) || run.title === titleFromPrompt(prompt))) return null
    const t = short(
      clean(
        await completeText(
          'Request: ' +
            String(prompt).slice(0, 400) +
            '\n\nAnswer: ' +
            String(answer).slice(0, 600) +
            '\n\nGive this conversation a title of 2 to 5 words. Reply with the title only.',
          {
            system:
              'You name conversations in a personal agent app (chats about work, code, the web, anything). Plain words, no quotes, no punctuation at the end.',
            settings,
            timeoutMs: 20000,
            authority,
          },
        ),
      ),
    )
    if (!t || t.length < 3) return null
    let renamed = false
    updateRun(runId, (r) => {
      if (isDefaultTitle(r.title) || r.title === titleFromPrompt(prompt)) {
        r.title = t
        renamed = true
      }
    })
    if (renamed && rename) rename(runId, t)
    return renamed ? t : null
  } catch {
    return null
  }
}
