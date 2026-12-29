// The vertical rhythm of what the agent did: every gap and height in the tool area is a multiple of 4 px, so blocks line up and no band of empty space is left by chance.
// Pure constants (nothing to draw), shared by the step lines, their opened bodies, the thought, "Who did what" and the files-changed card.
export const SP = {
  unit: 4,
  gap: 8, // between two blocks, and the padding at the top and bottom of an opened body
  line: 20, // one line of 13 px text, or of monospace output
  fold: 24, // a fold line (a chevron and a quiet label), a headline line, one row of a list
  step: 32, // a step line
  pad: 12, // inside a box (a command, a diff)
  indent: 20, // where an opened body's text starts, under the step's sentence (the same left edge as a headline's words)
}
