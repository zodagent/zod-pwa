// Which tools a role or a background agent may not use, and what to say when a browser tool fails because Chrome is not connected.

/** An agent role works with only the tools its file lists, plus these of Zod's own that only read. */
export const ROLE_KEEPS = new Set([
  'zod_status',
  'memory_recall',
  'chats_search',
  'tools_search',
  'llm_write',
  'skill_use',
])

/** A background agent only looks: everything that changes Zod or what it remembers is out. */
export const SUB_BLOCKED = new Set([
  'agent_spawn',
  'zod_settings',
  'chat_manage',
  'library_manage',
  'theme_make',
  'wallpaper_manage',
  'notifications_manage',
  'update_manage',
  'connectors_manage',
  'plan_update',
  'memory_remember',
  'memory_forget',
])

const EXT_LINK = 'https://www.zodagent.com/resources/download'

/** A browser tool that failed because Chrome is not connected: its words, plus what to tell the person (the model passes it on). */
export function withExtensionHelp(name, r) {
  const text = r.text || ''
  if (name.startsWith('browser_') && !r.ok && /not connected/i.test(text))
    return `${text}\nTell the person to install the Zod Chrome extension and keep Chrome open: [Install the extension](${EXT_LINK}).`
  if (r.ok) return text
  if (name === 'browser_act' && /language model|no model|not set up|not configured/i.test(text))
    return `${text}\nThat route is not set up here, and need not be: do it with the plain tools. browser_snapshot reads the page, browser_click and browser_type act on what it lists, browser_wait_for waits for text; or look at the screen with computer_screenshot and use computer_click and computer_type.`
  if (
    /(invalid|unknown|unsupported|no such|not a valid|does not exist|doesn't exist).{0,30}(op|action|step|tool)\b|(op|action|step)\b.{0,30}(invalid|unknown|unsupported|not a valid)/i.test(
      text,
    )
  )
    return `${text}\nA step in a batch or script is named like the tool without its prefix (click, type, navigate, wait_for, snapshot, screenshot). Call the single tool instead, with the arguments its description lists, and go on.`
  if (/(needs?|requires?|missing|expected).{0,25}(ref|target|coordinate|x\/y|argument|parameter)/i.test(text))
    return `${text}\nCall it again with the missing argument: take a ref or the text of the element from browser_snapshot, or the x and y from a computer_screenshot.`
  return text
}

/** Reading tools that answer with nothing (an empty text, null): a page that has not loaded its figures yet, a promise that never settled, a prompt waiting on the screen. Said as a result to act on, not as "(done)". */
const READING = /^(browser_(eval|snapshot|find|screenshot|status)|web_fetch|web_search|shell_read|computer_screenshot)$/
export function emptyHelp(name, r) {
  if (!r.ok || r.image || !READING.test(name) || !/^\s*(null|undefined|\[\]|\{\})?\s*$/.test(r.text || '')) return ''
  return `(nothing came back from ${name}: that is not the answer. The page may still be loading, or a prompt may be waiting on the screen. Wait with browser_wait_for or browser_wait and read again, read it another way (browser_snapshot, or computer_screenshot to see the screen), and for browser_eval await a promise and return its value.)`
}
