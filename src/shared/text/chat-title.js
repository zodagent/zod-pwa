// A chat is named after what it was asked, until the model gives it a better name. "New chat" only shows before anything is said.
export const DEFAULT_CHAT_TITLE = 'New chat'
const DEFAULTS = new Set(['', 'new run', 'new chat', 'new routine'])
export const isDefaultTitle = (t) =>
  DEFAULTS.has(
    String(t || '')
      .trim()
      .toLowerCase(),
  )

// the first line of the request, cut at a word at about 50 characters
export function titleFromPrompt(prompt, max = 50) {
  // the browser panel puts the page it is on in front of the question ([The page I am on: …], [What I have selected: …], [The page text …]): the title is the question
  const asked = String(prompt || '').replace(
    /^(\[(?:The page I am on|What I have selected|The page text)[\s\S]*?\]\n+)+/,
    '',
  )
  const line =
    asked
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) || ''
  const clean = line
    .replace(/\s+/g, ' ')
    .replace(/^[#>*\-\s]+/, '')
    .trim()
  if (!clean) return DEFAULT_CHAT_TITLE
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 20)).replace(/[,;:.\-\s]+$/, '')}...`
}
