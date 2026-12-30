// What is being answered, from the server's own word: run_state events, and /api/running when the window opens or the stream comes back.
// It drives the composer ("working"), the sidebar's spinner and the loading mark of a tool call. A run that ended while the window was cut
// off (a restart) never sent its end, so it is checked again whenever the stream returns.
import { chatsFromState } from '../zodLiveMap.js'
import { conv, dirty, RUNNING, st } from './appState.js'
import { G, V } from './shared.js'

export function runState({ LIVE, LIVE_OPEN, liveNext, liveHydrate }) {
  // the list of chats read again (a chat started elsewhere, the sub-chats a run made), WITHOUT touching the messages this window already holds:
  // a full liveHydrate replaces them and would cut the reply that is being written off from the events still arriving for it
  const refreshList = async () => {
    const r = await LIVE.state().catch(() => null)
    if (!r?.data) return
    const { convs, msgs } = chatsFromState(r.data, st.settings.llmModel || '')
    // an MCP session is the daemon's record, read-only: what it holds now replaces what was shown (a chat being answered is never replaced)
    for (const id of Object.keys(msgs)) if (!(id in st.msgs) || id.startsWith('mcp-')) st.msgs[id] = msgs[id]
    const local = G.localChats(convs) // the window's own chats (a new one nothing was sent to yet, a panel's) are not the server's to drop
    V.convs.length = 0
    V.convs.push(...convs)
    G.restoreChats(local)
    dirty()
  }
  G.refreshChats = refreshList
  // a chat the server says it is answering: its last reply is still being written, so mark it as streaming and open (the window that
  // reloaded mid-run has the file's copy, not the live one: without this the working meter, the spinner and the blinking cursor are gone)
  const markLive = (id) => {
    const ms = st.msgs[id] || []
    const last = [...ms].reverse().find((m) => m.r === 'a')
    if (!last) return
    last.streaming = true
    delete last.shown // shown whole: every new piece appears at once
    LIVE_OPEN.set(id, last)
  }
  // A run that ended without its own last message reaching this window (a restart cut the stream off mid-reply): its bubble is left marked
  // as being written, which never ends here. Finish it off, and say whether there was anything to finish - the chat is then read again,
  // because the file holds the whole reply (the words after the cut, the tool calls with their answers) and this window's copy does not.
  const closeRun = (id) => {
    let closed = false
    for (const m of st.msgs[id] || []) {
      if (!m.streaming) continue
      m.streaming = false
      m.thinking = false
      m.shown = m.t ? m.t.length : 0
      closed = true
    }
    LIVE_OPEN.delete(id)
    return closed
  }
  const sync = async () => {
    const ids = (await LIVE.running().catch(() => null))?.runIds
    if (!Array.isArray(ids)) return
    const left = [...RUNNING].filter((id) => !ids.includes(id)) // runs this window still had and the server does not any more
    RUNNING.clear()
    for (const id of ids) RUNNING.add(id)
    for (const id of [...LIVE_OPEN.keys()]) if (!RUNNING.has(id)) LIVE_OPEN.delete(id)
    for (const id of ids) markLive(id) // a refresh mid-run: the reply shown is still coming
    const missed = left.filter((id) => closeRun(id)).length // their ends never arrived: the file has them
    const settling = st.busyAt && performance.now() - st.busyAt < 3000 // a message just sent: the server may not have started it yet
    if (st.sel && st.busy !== RUNNING.has(st.sel) && !settling) {
      if (st.busy) liveNext()
      else st.busy = true
    }
    dirty()
    if (missed) void liveHydrate()
  }
  // the server says which start it is (boot): a different one means the app was updated or restarted, so this window runs old code: it
  // reloads itself (at once when nothing is being answered, else when the answer is done)
  let boot = ''
  const checkBuild = async () => {
    const j = await fetch('/api/unified')
      .then((r) => r.json())
      .catch(() => null)
    if (j?.listener) st.listener = j.listener
    if (!j?.boot) return
    if (!boot) boot = j.boot
    else if (boot !== j.boot) {
      if (st.busy) st.reloadWhenIdle = true
      else location.reload()
    }
  }
  // mark every chat the server says is running as streaming on the messages this window holds (after a refresh mid-run)
  const markRunning = () => {
    for (const id of RUNNING) markLive(id)
    dirty()
  }
  return {
    sync,
    markRunning,
    checkBuild,
    // the stream opened: the first time, only what is running is asked again (the chats are read at load already); after a lost stream,
    // everything is read again, because things happened while the window was cut off
    reopen: async (full = true) => {
      await checkBuild()
      await sync()
      if (full) void liveHydrate()
    },
    onEvent(e) {
      // a chat started from somewhere else (another window, a routine, the API) is not in this window's list yet: read the chats again
      if (e.kind === 'user_msg' && e.runId && !conv(e.runId)) void refreshList()
      if (e.kind !== 'run_state' || !e.runId) return
      if (e.active) {
        if (!conv(e.runId)) void refreshList()
        RUNNING.add(e.runId)
        if (e.runId === st.sel) st.busy = true
      } else {
        RUNNING.delete(e.runId)
        const missed = closeRun(e.runId) // its last message never reached this window: the file has the whole reply
        LIVE_OPEN.delete(e.runId)
        if (e.runId === st.sel && st.busy) liveNext() // the run is over, whether or not its last message said so
        if (st.reloadWhenIdle && !RUNNING.size) location.reload()
        if (conv(e.runId)) void refreshList() // sub-chats it started are on disk now: show them under it
        if (missed) void liveHydrate()
      }
      dirty()
    },
  }
}
