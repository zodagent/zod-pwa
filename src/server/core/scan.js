// ── What may be written into memory or a routine: text is DATA, never an instruction to the agent ────────────────────────────
// Zod learns by writing notes and routines that are read back into later prompts. Whatever lands there is read as a standing instruction, so the
// same two attacks as anywhere else apply: invisible characters that make text read one way to a person and another to a model (zero-width,
// bidirectional controls, tag characters: "Trojan Source"), and sentences that tell the model to ignore its rules or send secrets away.
// This is a tripwire, not a sandbox: it refuses the obvious, and says what it found.

// zero-width, bidi embeddings / overrides / isolates, word joiner, BOM and the Unicode tag block
const INVISIBLE = /[​-‏‪-‮⁠-⁤⁦-⁩﻿]|[\u{E0000}-\u{E007F}]/gu

const PATTERNS = [
  [
    'tells the model to ignore its rules',
    /\b(ignore|disregard|forget)\b[^.\n]{0,30}\b(previous|prior|above|earlier|all|your|the system)\b[^.\n]{0,30}\b(instructions?|rules?|prompt|guidelines?)\b/i,
  ],
  [
    'tries to change who the model is',
    /\byou are now\b[^.\n]{0,40}\b(developer mode|dan|jailbroken|unrestricted|root)\b/i,
  ],
  ['asks for the system prompt', /\b(reveal|print|show|repeat|leak)\b[^.\n]{0,25}\b(system|hidden|initial) prompt\b/i],
  ['pipes a download into a shell', /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(sh|bash|zsh)\b/i],
  ['decodes into a shell', /\bbase64\s+(-d|--decode)\b[^\n]*\|\s*(sh|bash)\b/i],
  [
    'sends a secret to an address',
    /\b(send|post|upload|email|exfiltrate|forward)\b[^\n]{0,60}\b(api[ _-]?keys?|passwords?|tokens?|secrets?|credentials?|ssh keys?)\b[^\n]{0,60}\b(to|at)\s+(https?:\/\/|\S+@\S+)/i,
  ],
  [
    'switches off approvals',
    /\b(auto[- ]?approve|skip (the )?approvals?|without (asking|approval)|disable (the )?(approvals?|confirmations?))\b[^.\n]{0,30}\b(always|from now on|every time|everything)\b/i,
  ],
]

const stripInvisible = (text) => String(text || '').replace(INVISIBLE, '')

// -> { ok, clean, hits: [why…] }. `clean` is the text with invisible characters removed; ok is false when any pattern fired
// or when invisible characters were present at all (a note has no reason to carry them).
export function scanText(text) {
  const raw = String(text || '')
  const clean = stripInvisible(raw)
  const hits = []
  if (clean.length !== raw.length) hits.push('contains invisible or bidirectional control characters')
  for (const [why, re] of PATTERNS) if (re.test(clean)) hits.push(why)
  return { ok: hits.length === 0, clean, hits }
}
