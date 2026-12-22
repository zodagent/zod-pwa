// Favourite wallpapers: a star on a picture keeps it in a short list of your own, so it is easy to find again among the library's hundreds. The
// list is kept in the settings (st.settings.wallFavs, the pictures' addresses), and "Favourites" in the picker or in Settings shows only these.

import { dirty, st } from './appState.js'
import { toast } from './chatActions.js'
import { V } from './shared.js'

const MAX = 200

export const favs = () => (Array.isArray(st.settings.wallFavs) ? st.settings.wallFavs : [])
export const isFav = (u) => favs().includes(u)

export function toggleFav(u) {
  const was = isFav(u)
  st.settings.wallFavs = was ? favs().filter((x) => x !== u) : [u, ...favs()].slice(0, MAX)
  toast(was ? 'Removed from your favourites' : 'Kept in your favourites')
  V.persist()
  dirty()
}

/** the picker shows only the favourites (true) or every picture (false) */
export function showFavsOnly(v) {
  st.wallFavOnly = !!v
  st.wallN = 0
  st.wallPage = 1
  dirty()
}
