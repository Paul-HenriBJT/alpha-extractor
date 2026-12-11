// Alpha Extract: the Extractor. Everything the algorithm does is in these files.
export type { Candidate, Feedback, Item, Model, Pick, Source, SourceKind } from './types.ts'
export { extract } from './extract.ts'
export type { Alpha, Post } from './extract.ts'
export {
  buildPrompt,
  parsePicks,
  rank,
  ModelSetupError,
  MAX_KEPT,
  MIN_SCORE,
  WHY_MAX_WORDS,
  FEEDBACK_MEMORY,
  RANK_ATTEMPTS,
} from './rank.ts'
export { selectCandidates, MAX_CANDIDATES, WINDOW_HOURS, WIDE_WINDOW_HOURS, MIN_POOL, FRESH_HOURS } from './select.ts'
export { checkSource, clean, discoverFeed, lookupXUsers, parseFeed, readFeed, readReddit, readSource, readXAccount } from './read.ts'
export type { CheckResult, XUser } from './read.ts'
export { PACKS, DEFAULT_PACKS, defaultFocus, packSources } from './packs.ts'
export type { Pack } from './packs.ts'
