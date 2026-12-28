// The blind experiment's fixed choices, in one place, written before the runs that use them.
/** Scenario seeds: scenario(level, seed, split) with seed = n * 3 + (0 train, 1 val, 2 test); the generator throws on a mismatch. A range is [base, base + n). */
export const LEDGER = {
  train: { split: 'train', use: 'training and tuning; the train residue class is never evaluated' },
  validation: { split: 'val', base: 2000, n: 40, use: 'choose among candidates' },
  dev: { split: 'test', base: 40000, n: 200, use: 'exploratory: design and debug the suites' },
  final: {
    split: 'test',
    base: 200000,
    n: 400,
    use: 'confirmatory evaluation: run once, after the gates and the champions are frozen',
  },
}
export const VALIDATION = {
  split: 'val',
  base: LEDGER.validation.base,
  n: LEDGER.validation.n,
  levels: [3, 4, 5, 6, 7, 8],
}

/** Controllers: a sensory variant, recurrent or not, and the parameter budget (identical across variants unless the experiment is about size). */
export const VARIANTS = {
  'S-core': { sense: 'core', stateless: true, budget: 1000 }, // feedback only, no memory at all
  'R-core': { sense: 'core', stateless: false, budget: 1000 }, // recurrent memory, feedback only
  'S-hist': { sense: 'hist', stateless: true, budget: 1000 }, // no memory, the runtime keeps the history for it
  'R-hist': { sense: 'hist', stateless: false, budget: 1000 },
  'S-full': { sense: 'full', stateless: true, budget: 1000 },
  'R-full': { sense: 'full', stateless: false, budget: 1000 },
  'R-oracle': { sense: 'oracle', stateless: false, budget: 1000 }, // PRIVILEGED: reads the hidden kind; measures what that information is worth, never a claim
  'R-full-4K': { sense: 'full', stateless: false, budget: 4000 },
  'R-full-16K': { sense: 'full', stateless: false, budget: 16000 },
}
export const TRAIN_LEVELS = [1, 2, 3, 4, 5, 6, 7, 8]
export const curriculum = (g) => [
  { levels: [1, 2], gens: Math.round(g * 0.6) },
  { levels: [1, 2, 3, 4], gens: Math.round(g * 0.9) },
  { levels: [1, 2, 3, 4, 5, 6], gens: Math.round(g * 1.2) },
  { levels: TRAIN_LEVELS, gens: Math.round(g * 1.8) },
]
export const flat = (g) => [{ levels: TRAIN_LEVELS, gens: Math.round(g * 3.9) }]
export const G0 = 100
export const POP = { pop: 64, episodes: 24 }

/** [variant, method, seeds, generation scale] */
export const RUNS = [
  ['S-core', 'evolution', [7, 107, 207, 307, 407], 1],
  ['R-core', 'evolution', [7, 107, 207, 307, 407], 1],
  ['S-hist', 'evolution', [7, 107, 207, 307, 407], 1],
  ['R-hist', 'evolution', [7, 107, 207, 307, 407], 1],
  ['S-full', 'evolution', [7, 107, 207, 307, 407], 1],
  ['R-full', 'evolution', [7, 107, 207, 307, 407, 507, 607, 707], 1],
  ['R-full', 'evolution-flat', [7, 107, 207], 1],
  ['R-oracle', 'evolution', [7, 107, 207], 1],
  ['R-full-4K', 'evolution', [7, 107, 207], 1],
  ['R-full-16K', 'evolution', [7, 107, 207], 1],
]
