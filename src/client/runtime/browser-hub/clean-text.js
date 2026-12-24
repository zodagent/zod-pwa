// A model that is not given tools sometimes writes a tool call as text (<tool_call>…</tool_call>, a bare function-call tag). It is not an answer and is not shown:
// the reply is cut at the first such tag (letters that might be the start of one are held back until they are known not to be).
const TAG = /<\/?(tool_call|tool_calls|function_call|function_calls|tool_response|tool_use|tool_result)\b/i
const OPENERS = [
  '<tool_call',
  '<tool_calls',
  '<function_call',
  '<function_calls',
  '<tool_response',
  '<tool_use',
  '<tool_result',
  '</tool_call',
  '</function_call',
]

/** push(chunk) -> the text that may be shown now; flush() -> what was held back at the end. */
export function cleaner() {
  let held = ''
  let cut = false
  const settle = (text) => {
    const m = TAG.exec(text)
    if (m) {
      cut = true
      return text.slice(0, m.index)
    }
    const i = text.lastIndexOf('<')
    const tail = i >= 0 ? text.slice(i).toLowerCase() : ''
    if (tail && OPENERS.some((o) => o.startsWith(tail) && tail.length < o.length)) {
      held = text.slice(i)
      return text.slice(0, i)
    }
    held = ''
    return text
  }
  return {
    push(chunk) {
      if (cut) return ''
      return settle(held + chunk)
    },
    flush() {
      const rest = cut ? '' : held
      held = ''
      return rest
    },
    get cut() {
      return cut
    },
  }
}
