// The experiment's fixed choices, in one place. Anything that decides what is trained, chosen or tested is written here before the runs that use it.
// A seed names a scenario; which seeds serve which purpose is the ledger below, and the ledger's ranges may not overlap (a test checks it).

/** Scenario seeds: scenario(level, seed, split) with seed = n * 3 + (0 train, 1 val, 2 test). A range is [base, base + n) over n. */
export const LEDGER = {
  /** training streams (learn.js trainSeedOf): the train residue class, never evaluated */
  train: {
    split: 'train',
    use: 'training and tuning',
    note: 'drawn by trainSeedOf; the train residue class is never evaluated',
  },
  /** choosing among candidates, and choosing the hand-written reference */
  validation: { split: 'val', base: 1000, n: 60, use: 'choose among candidates (champion, reference baseline)' },
  /** exploratory work: the adversarial and generalization suites were designed and debugged on these; looking at them is allowed */
  dev: { split: 'test', base: 20000, n: 200, use: 'exploratory: design and debug the suites' },
  /** the confirmatory evaluation: run once, after the candidate and the gates are frozen (final.mjs refuses a second run) */
  final: { split: 'test', base: 100000, n: 500, use: 'confirmatory held-out evaluation' },
  /** used by the earlier lab and promotion gate (before this experiment): never reused for confirmation */
  legacy: [
    { split: 'test', base: 0, n: 100, use: 'earlier lab benchmark' },
    { split: 'test', base: 5000, n: 100, use: 'earlier promotion gate' },
    { split: 'val', base: 500, n: 40, use: 'earlier validation' },
  ],
}

export const VALIDATION = {
  split: 'val',
  base: LEDGER.validation.base,
  n: LEDGER.validation.n,
  levels: [3, 4, 5, 6, 7],
}

/** Architectures: hidden units. 13 recurrent units is 954 trainable weights with the 40 observation inputs. */
export const ARCHS = {
  '1K': { hidden: 13, stateless: false },
  '1K-stateless': { hidden: 16, stateless: true },
  '4K': { hidden: 40, stateless: false },
  '16K': { hidden: 101, stateless: false },
}

export const TRAIN_LEVELS = [1, 2, 3, 4, 5, 6, 7]
/** Evolution in curriculum stages (each from where the last stopped), and the same total number of generations in one stage with every level at once. */
export const curriculum = (g) => [
  { levels: [1, 2, 3], gens: g },
  { levels: [1, 2, 3, 4, 5], gens: Math.round(g * 1.5) },
  { levels: TRAIN_LEVELS, gens: Math.round(g * 2.5) },
]
export const flat = (g) => [{ levels: TRAIN_LEVELS, gens: g * 5 }]
export const G0 = 100
export const POP = { pop: 64, episodes: 24 }

/** The runs: [architecture, method, seeds, generation scale]. Every run logs every candidate it makes. */
export const RUNS = [
  ['1K', 'evolution', [7, 107, 207, 307, 407, 507, 607, 707], 1],
  ['1K', 'evolution-flat', [7, 107, 207, 307, 407], 1],
  ['1K', 'hybrid', [7, 107, 207, 307, 407], 1],
  ['1K', 'reinforce', [7, 107, 207, 307, 407], 1],
  ['1K', 'evolution-long', [7, 107, 207], 3],
  ['1K-stateless', 'evolution', [7, 107, 207, 307, 407], 1],
  ['4K', 'evolution', [7, 107, 207, 307, 407], 1],
  ['16K', 'evolution', [7, 107, 207, 307, 407], 1],
  ['16K', 'evolution-long', [7, 107, 207], 3],
]
