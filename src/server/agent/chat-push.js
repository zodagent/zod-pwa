// Tell the open windows the list of chats changed.
import { listChats } from '../../zod/chats.js'

export const pushChats = (hub) =>
  hub?.broadcastChat?.({
    type: 'chat',
    runId: null,
    event: { kind: 'state_patch', runId: null, patch: { chats: listChats() } },
  })
