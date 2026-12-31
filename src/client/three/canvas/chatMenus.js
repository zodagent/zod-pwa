// The menus of a chat and of a folder (right-click, the ... button): shown as an answer in the chat, each choice a row to press. Each says which chat and which folder it is for.
import {
  conv,
  dirty,
  folderNow,
  projById,
  projHere,
  projMove,
  projOfConv,
  projRemove,
  projUse,
  select,
  st,
} from './appState.js'
import { LIVE, openMenu, serverChatIds, startChat, toast } from './chatActions.js'
import { useNoFolder } from './folderInline.js'
import { aboutChat, aboutFolder } from './menuAbout.js'
import { G, V } from './shared.js'

export function projMenu(pj, x, y) {
  const items = [
    {
      label: 'New chat here',
      ic: 'plus',
      fn: () => {
        projUse(pj)
        startChat()
      },
    },
    st.proj === pj.id
      ? { label: 'Stop working in this folder', ic: 'folder', fn: useNoFolder }
      : {
          label: 'Work in this folder',
          ic: 'folder',
          fn: () => {
            projHere(pj)
            toast(`Working in ${pj.folder}`)
          },
        },
    { label: 'Remove folder', ic: 'trash', danger: true, fn: () => projRemove(pj) },
  ]
  openMenu(x, y, Object.assign(items, { about: aboutFolder(pj.name, pj.folder) }))
}

export function convMenu(id, x, y) {
  const c = conv(id)
  if (!c) return
  const pj = projById(projOfConv(c)),
    path = folderNow(id)
  const items = [
    {
      label: c.pin ? 'Unpin' : 'Pin to top',
      ic: 'pin',
      fn: () => {
        c.pin = !c.pin
        V.persist()
      },
    },
    {
      label: 'Ask Zod to summarize',
      fn: () => G.askZodIn(id, 'Summarize this chat in a few lines: what we decided and what is left to do.'),
    },
    {
      label: 'Rename',
      ic: 'pencil',
      fn: () => {
        st.ren = { id, text: c.title }
        st.kb = 'rename'
        G.focusSink()
      },
    },
    {
      label: 'Duplicate',
      ic: 'copy',
      fn: () => {
        const n = { ...c, id: `d${Date.now().toString(36)}`, title: `${c.title} (copy)`, pin: false }
        V.convs.splice(V.convs.indexOf(c) + 1, 0, n)
        st.msgs[n.id] = (st.msgs[id] || []).map((m) => ({ ...m }))
        V.persist()
        toast('Duplicated')
      },
    },
    ...st.projects
      .filter((q) => projOfConv(c) !== q.id)
      .map((q) => ({ label: `Move to ${q.name}`, ic: 'folder', fn: () => projMove(c, q) })),
    ...(projOfConv(c) ? [{ label: 'Remove from project', ic: 'folder', fn: () => projMove(c, null) }] : []),
    { label: 'Archive', ic: 'folder', fn: () => removeConv(id, 'Archived') },
    { label: 'Delete', ic: 'trash', danger: true, fn: () => removeConv(id, 'Deleted') },
  ]
  openMenu(
    x,
    y,
    Object.assign(items, {
      about: aboutChat(c.title, pj || path ? { name: pj?.name || '', path: pj?.folder || path } : null),
    }),
  ) // the menu says which chat and which folder it is for
}

function removeConv(id, word) {
  const idx = V.convs.findIndex((c) => c.id === id),
    c = V.convs[idx]
  if (!c) return
  const kids = V.convs.filter((k) => k.parent === id),
    all = [c, ...kids]
  V.convs = V.convs.filter((k) => !all.includes(k))
  if (LIVE && serverChatIds.has(id)) LIVE.chatOp('delete', id).catch(() => {})
  if (st.sel === id || kids.some((k) => k.id === st.sel))
    select((V.convs.find((k) => k.g === 1) || V.convs[0] || { id: 'c0' }).id)
  V.persist()
  toast(`${word} “${c.title.length > 26 ? `${c.title.slice(0, 26)}…` : c.title}”`, () => {
    V.convs.splice(Math.min(idx, V.convs.length), 0, ...all)
    V.persist()
    dirty()
  })
}
