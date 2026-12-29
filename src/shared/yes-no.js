// A person who is asked "Allow this?" often types the answer instead of pressing the button. This reads a short reply as a yes, a no, or neither.
const YES =
  /^(y|yes|yep|yeah|yup|ok|okay|sure|allow|allowed|go|go ahead|do it|approve|approved|please do|haan|ha|theek hai)\b[\s.!]*$/i
const NO = /^(n|no|nope|nah|deny|denied|stop|cancel|don'?t|do not|never mind|nevermind|nahi|na)\b[\s.!]*$/i

/** true for a yes, false for a no, null for anything else (a new request: it is not an answer). */
export function yesNo(text) {
  const t = String(text || '').trim()
  if (!t || t.length > 40) return null
  if (YES.test(t)) return true
  if (NO.test(t)) return false
  return null
}
