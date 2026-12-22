// A request's duration, in seconds: digits ("5 minutes", "90 seconds") AND word numbers ("ten minutes", "ninety seconds") AND the
// common implicit forms ("an hour", "a minute", "half an hour"). No model - this is what util:timer used to be missing (its old
// digit-only regex left every word-number and "an hour" phrasing unmatched, which is exactly the gap the model comparisons found).
const WORDS = {
  half: 0.5,
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  ninety: 90,
}
const UNIT = {
  s: 1,
  sec: 1,
  secs: 1,
  second: 1,
  seconds: 1,
  m: 60,
  min: 60,
  mins: 60,
  minute: 60,
  minutes: 60,
  h: 3600,
  hr: 3600,
  hrs: 3600,
  hour: 3600,
  hours: 3600,
  day: 86400,
  days: 86400,
}

// "ten" | "half" | "twenty five" (word-word, e.g. "twenty five minutes") -> a number, or null
function wordNumber(text) {
  const words = text.trim().toLowerCase().split(/\s+/)
  if (words.length === 1) return WORDS[words[0]] ?? null
  if (words.length === 2 && WORDS[words[0]] >= 20 && WORDS[words[1]] < 10) return WORDS[words[0]] + WORDS[words[1]]
  return null
}

// text -> { seconds, matched } | null
export function parseDuration(text) {
  const t = String(text || '')
  // "half an hour" / "half a minute": the special case where a number word precedes another number word
  const half = /\bhalf\s+(?:an?\s+)?(hour|minute|min|day)s?\b/i.exec(t)
  if (half) {
    const u = UNIT[half[1].toLowerCase()]
    return { seconds: Math.round(u / 2), matched: half[0] }
  }
  // digits, e.g. "5 minutes", "1.5 hours", "90s"
  const digit = /(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?)\b/i.exec(t)
  if (digit) {
    const u = UNIT[digit[2].toLowerCase()]
    return { seconds: Math.round(Number(digit[1]) * u), matched: digit[0] }
  }
  // word numbers, e.g. "ten minutes", "an hour", "twenty five seconds"
  const word =
    /\b((?:a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|forty|fifty|sixty|ninety)(?:\s+(?:one|two|three|four|five|six|seven|eight|nine))?)\s+(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)\b/i.exec(
      t,
    )
  if (word) {
    const n = wordNumber(word[1])
    const u = UNIT[word[2].toLowerCase()]
    if (n != null) return { seconds: Math.round(n * u), matched: word[0] }
  }
  return null
}
