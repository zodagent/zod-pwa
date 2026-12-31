// The words of a message, for a preview: the blocks Zod draws in the chat (```zod-steps, ```zod-home, …) are not words, and neither are the marks of markdown.

/** @param {unknown} t */
export const sayWords = (t) =>
  String(t || '')
    .replace(/```zod-[\w-]+[\s\S]*?(?:```|$)/g, ' ')
    .replace(/^\s*(?:#{1,6}|>|[-*+])\s+/gm, '')
    .replace(/^[\s|:-]+$/gm, '') // the rule under a table's head
    .replace(/\*\*|`+/g, '')
    .replace(/\|/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
