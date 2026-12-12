import { buildPrompt, rank } from './rank.ts'
import { select } from './select.ts'
import type { Selection } from './select.ts'
import type { Candidate, Feedback, Model, Pick } from './types.ts'

export type Post = Candidate & { published: Date }
export type Alpha<T> = { post: T; rank: number; score: number; why: string }

export type Extraction<T> = {
  // What the selection step did, with its counts.
  selection: Selection<T>
  // The posts that were kept, best first.
  alphas: Alpha<T>[]
  // The exact words sent to the model, and its raw answer. Null when there was nothing to rank.
  prompt: { system: string; user: string } | null
  answer: string | null
}

// The whole algorithm in one call. Two steps:
//   1. select: plain rules pick the candidates (select.ts)
//   2. rank: the model keeps the few that are alpha for this reader, and code applies the limits (rank.ts)
// It returns everything it used and decided, so a run can be explained afterwards.
export async function extract<T extends Post>(input: {
  model: Model
  focus: string
  feedback: Feedback[]
  posts: T[]
  limit?: number
  shown?: (post: T) => boolean
  now?: Date
}): Promise<Extraction<T>> {
  const selection = select(input.posts, { now: input.now, shown: input.shown })
  const { candidates } = selection
  if (candidates.length === 0) return { selection, alphas: [], prompt: null, answer: null }
  const asked = { focus: input.focus, feedback: input.feedback, candidates, limit: input.limit }
  let answer: string | null = null
  const picks: Pick[] = await rank(input.model, asked, { onAnswer: (text) => (answer = text) })
  return {
    selection,
    alphas: picks.map((p, n) => ({ post: candidates[p.i], rank: n + 1, score: p.score, why: p.why.slice(0, 220) })),
    prompt: buildPrompt(asked),
    answer,
  }
}
