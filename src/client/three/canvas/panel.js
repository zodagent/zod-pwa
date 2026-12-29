// The browser extension's side panel (?panel=1): the same canvas app, one narrow chat beside the page the person is looking at.
// The extension's panel page (extension/chrome/sidepanel.js) posts what the active tab shows ({ type: 'zod-page', url, title, selection, text });
// it goes to the model with each message, as context only the model reads. Chats started here are named panel-… so the agent knows
// what they are about (agent/harness.js panelNote). The width does the rest: at panel width the sidebar and the context panel are
// overlays, closed until opened.
import { dirty, st } from './appState.js'
import { G, V } from './shared.js'

let page = null

function pageContext() {
  if (!page) return ''
  const bits = [`The person is looking at this page: ${page.title || '(no title)'} (${page.url || 'unknown address'}).`]
  if (page.selection) bits.push(`They have selected: ${page.selection}`)
  if (page.text) bits.push(`The page's text:\n${page.text}`)
  return bits.join('\n\n')
}

if (V.PANEL) {
  st.sidebar = false
  st.right = false
  addEventListener('message', (e) => {
    const m = e.data
    if (m?.type !== 'zod-page') return
    page = {
      url: String(m.url || '').slice(0, 500),
      title: String(m.title || '').slice(0, 200),
      selection: String(m.selection || '').slice(0, 4000),
      text: String(m.text || '').slice(0, 16000),
    }
    dirty()
  })
}

Object.assign(G, {
  // every message carries what the chat's screens show (chatUiNotes.js); in the side panel also the page it sits on
  panelExtra: () => ({ ui: G.uiNotes?.(st.sel) || '', ...(V.PANEL && page ? { context: pageContext() } : {}) }),
  panelInfo: () => ({ panel: !!V.PANEL, sidebar: !!st.sidebar, right: !!st.right, page, context: pageContext() }),
})
