// The two questions the window asks the decision model to make something for it: colours for a phrase (/api/colors) and a component for the chat (/api/ui).
import { colorsAnswer } from './colors.js'
import { uiAnswer } from './ui-compose.js'

/** One handler for both routes (the hub routes /api/colors and /api/ui here): the path says which. */
export const makeAnswer = (req, settings) =>
  (new URL(req.url).pathname.endsWith('/ui') ? uiAnswer : colorsAnswer)(req, settings)
