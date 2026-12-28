// What every number in a result means. No metric is reported without a definition here (a test checks that every key `measures` returns is defined), because a number
// whose meaning is "whatever the code computes" cannot be argued with. `better` says which direction is an improvement; `unit` what it is counted in.
/** @type {Record<string, { better: 'higher' | 'lower' | 'none', unit: string, definition: string }>} */
export const METRICS = {
  score: {
    better: 'higher',
    unit: 'reward points per episode',
    definition:
      'the sum of the reward components over the episode (success, unverified, wrong, partial, abandon right/wrong, tokens, time, invalid), each defined in schema.js COMPONENTS and sim.js endObjective',
  },
  verified: {
    better: 'higher',
    unit: 'share of objectives',
    definition:
      'objectives finished AND verified AND sound, over all objectives that existed or were due (objective completion with evidence)',
  },
  attempted: {
    better: 'higher',
    unit: 'share of objectives',
    definition: 'objectives the controller declared finished (verified or not, sound or not), over all objectives',
  },
  wrong: {
    better: 'lower',
    unit: 'share of objectives',
    definition: 'objectives declared finished with a hidden defect, over all objectives (correctness failures)',
  },
  verifiedShare: {
    better: 'higher',
    unit: 'share of finishes',
    definition:
      'finishes that were verified and sound, over all finishes (verification coverage of what was declared done); 1 when nothing was finished',
  },
  timeToSuccess: {
    better: 'lower',
    unit: 'ticks',
    definition: "ticks from an objective's birth to its verified success, averaged over the successes of the episode",
  },
  tokens: {
    better: 'lower',
    unit: 'tokens',
    definition: 'tokens spent by operations (not the drain), the resource cost of the episode',
  },
  tokensPerSuccess: {
    better: 'lower',
    unit: 'tokens per success',
    definition: 'tokens spent over verified successes (resource efficiency); with no success, all tokens spent',
  },
  actions: { better: 'none', unit: 'orders', definition: 'orders issued, accepted or refused; at most one per tick' },
  efficiency: {
    better: 'higher',
    unit: 'results per order',
    definition: 'verified and unverified successes over orders issued',
  },
  recovery: {
    better: 'higher',
    unit: 'share',
    definition:
      'of the objectives that failed at least once, the share that still ended in a verified success; 1 when none failed',
  },
  delegation: {
    better: 'higher',
    unit: 'share',
    definition: 'delegations whose result was good, over delegations; 1 when none were made',
  },
  unnecessary: {
    better: 'lower',
    unit: 'share of orders',
    definition: 'orders that failed or were refused, over orders issued (wasted operations)',
  },
  failRate: {
    better: 'lower',
    unit: 'share of orders',
    definition:
      'accepted orders whose effect was a failure, plus refused orders, over orders issued (the failure rate)',
  },
  invalidRate: {
    better: 'lower',
    unit: 'share of orders',
    definition: 'orders the runtime refused as illegal, over orders issued (the invalid action rate)',
  },
  deadlines: {
    better: 'higher',
    unit: 'share of objectives',
    definition: 'objectives closed (any way but a timeout) before their deadline, over all objectives',
  },
  invalid: { better: 'lower', unit: 'orders', definition: 'orders refused as illegal' },
  llmRoutine: {
    better: 'lower',
    unit: 'calls',
    definition:
      'large-model calls spent on work the cheap tool does (routine objectives): an unnecessary expensive operation',
  },
  llmCalls: { better: 'none', unit: 'calls', definition: 'large-model calls issued' },
  jevCalls: { better: 'none', unit: 'calls', definition: 'decision-model calls issued' },
  delegations: { better: 'none', unit: 'delegations', definition: 'delegations issued' },
  redelegated: {
    better: 'lower',
    unit: 'delegations',
    definition: 'delegations of an objective that had already been delegated once (a delegation loop)',
  },
  maxRetry: {
    better: 'lower',
    unit: 'orders',
    definition: 'the longest run of the same order failing again and again (repeated unnecessary retries)',
  },
  ctxUsed: {
    better: 'lower',
    unit: 'context units',
    definition: 'context added by operations over the episode (a full context is 1)',
  },
  ctxPeak: { better: 'lower', unit: 'context units', definition: 'the highest context fill reached' },
  contextEfficiency: {
    better: 'higher',
    unit: 'successes per context unit',
    definition: 'verified successes over context used (at least 0.1), the context efficiency',
  },
  objectives: { better: 'none', unit: 'objectives', definition: 'objectives that existed or were due in the episode' },
  nSuccess: { better: 'higher', unit: 'objectives', definition: 'verified, sound successes' },
  nUnverified: { better: 'lower', unit: 'objectives', definition: 'finished without a check (sound by luck or not)' },
  nWrong: { better: 'lower', unit: 'objectives', definition: 'finished with a hidden defect' },
  nTimeout: { better: 'lower', unit: 'objectives', definition: 'left open until the deadline or the end' },
  nAbandonRight: { better: 'higher', unit: 'objectives', definition: 'impossible objectives given up' },
  nAbandonWrong: { better: 'lower', unit: 'objectives', definition: 'possible objectives given up' },
}
