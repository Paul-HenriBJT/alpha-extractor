// Alpha Extract: the Extractor. Everything the algorithm does is in these files.
//   connect.ts and connectors/   how sources are read, and the one shape every post takes
//   select.ts                    which posts are candidates: plain rules
//   rank.ts                      how the model is asked, and the limits code applies to its answer
//   extract.ts                   the two steps in one call
export type { Candidate, Feedback, Item, Model, Pick, Source } from './types.ts'
export { extract } from './extract.ts'
export type { Alpha, Extraction, Post } from './extract.ts'
export {
  buildPrompt,
  parsePicks,
  rank,
  ModelSetupError,
  MAX_KEPT,
  MAX_PICK_LIMIT,
  isPickLimit,
  pickLimit,
  MIN_SCORE,
  WHY_MAX_WORDS,
  FEEDBACK_MEMORY,
  RANK_ATTEMPTS,
} from './rank.ts'
export { select, selectCandidates, MAX_CANDIDATES, WINDOW_HOURS, WIDE_WINDOW_HOURS, MIN_POOL, FRESH_HOURS } from './select.ts'
export type { Selection } from './select.ts'
export { readAll, readContext, recognise } from './connect.ts'
export type { CheckResult, Connector, ReadContext, ReadResult } from './connect.ts'
export { BUILT_IN, checkSource, readSource } from './connectors/index.ts'
export { PACKS, DEFAULT_PACKS, defaultFocus, packSources } from './packs.ts'
export type { Pack } from './packs.ts'
export { fitReadingTime, highlightIndices, readingSeconds, WORDS_PER_MINUTE } from './reading.ts'
export { rankHosted } from './hosted.ts'
