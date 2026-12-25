// Putting the pieces of a model's thinking together. A provider streams it in pieces that carry their own spaces and line breaks (" the", "yze", "\n\n"), so they are joined as they
// are; only a sentence that starts right after another sentence's end ("...facts." then "Then ...") gets the space it was missing.
export const THOUGHT_MAX = 20000

export function joinThought(prev, piece) {
  const a = String(prev || '')
  const b = String(piece || '')
  const gap = /[.!?:;]$/.test(a) && /^[A-Z]/.test(b) ? ' ' : ''
  return `${a}${gap}${b}`.slice(-THOUGHT_MAX)
}
