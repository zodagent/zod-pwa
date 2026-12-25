// What a failed run says in the chat: one calm sentence about what happened and what to do, never the provider's raw JSON or a status code.
/** @type {[RegExp, string][]} */
const RULES = [
  [
    /401|403|missing authentication|api key|unauthori[sz]ed|forbidden/i,
    'The model provider refused the API key. Check it in Settings, under Models.',
  ],
  [
    /\b402\b|out of credits|payment required|insufficient (credits|funds|balance)/i,
    'The model provider says the account is out of credits. Add credits there, or pick another model in Settings.',
  ],
  [
    /429|rate.?limit|too many requests|quota|credits/i,
    'The model provider is limiting requests right now. Try again in a minute, or add credits.',
  ],
  [
    /context|too long|maximum.*token|token limit/i,
    'This chat is longer than the model can read. Use Compact conversation, then ask again.',
  ],
  [/50[0-9]|overload|unavailable|bad gateway/i, 'The model provider is busy right now. Try again in a moment.'],
  [
    /econn|enotfound|fetch failed|network|could not be reached|timed? ?out|socket/i,
    'Zod could not reach the model provider. Check your connection and the address in Settings.',
  ],
  [/interrupted|restarted/i, 'This reply was cut off when Zod restarted.'],
  [/stopped|abort/i, 'Stopped.'],
]

/** One sentence for the person, from whatever the failure said. */
export function friendlyError(raw) {
  const text = String(raw?.message ?? raw ?? '').trim()
  if (!text) return 'Something went wrong. Try again.'
  for (const [re, say] of RULES) if (re.test(text)) return say
  // the provider's own words when it gave some ({"message":"..."}), else the first sentence, kept short
  const quoted = /"message"\s*:\s*"([^"]{4,200})"/.exec(text)?.[1]
  const plain = (quoted || text.replace(/^[a-z_]*error:?\s*/i, '').split(/\n/)[0]).replace(/[{}[\]"]/g, '').trim()
  return plain.slice(0, 200) || 'Something went wrong. Try again.'
}
