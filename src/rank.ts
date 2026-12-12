import type { Candidate, Feedback, Model, Pick } from './types.ts'

// The default ceiling for a digest, including the CLI and public feeds.
export const MAX_KEPT = 10
export const MAX_PICK_LIMIT = 50

export function isPickLimit(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_PICK_LIMIT
}

export function pickLimit(value?: number): number {
  return isPickLimit(value) ? value : MAX_KEPT
}

type Ranking = { focus: string; feedback: Feedback[]; candidates: Candidate[]; limit?: number }

// The score a post needs to be kept, out of 100.
export const MIN_SCORE = 50
// The longest a Why line may be, in words.
export const WHY_MAX_WORDS = 22
// How many of the reader's latest Keep and Skip answers the ranking sees.
export const FEEDBACK_MEMORY = 30
// How many times one ranking is tried before the run fails.
export const RANK_ATTEMPTS = 4

// A model problem that trying again will not fix: no key, a wrong model name, a refused request.
export class ModelSetupError extends Error {}

// The whole instruction the model gets. This is the objective of the algorithm, in words:
// keep the few posts that are alpha for this one reader, and cut everything else.
export function buildPrompt(input: Ranking): {
  system: string
  user: string
} {
  const { focus, feedback, candidates } = input
  const kept = feedback.filter((f) => f.feedback === 'keep').map((f) => `- ${f.title}`).join('\n')
  const skipped = feedback.filter((f) => f.feedback === 'skip').map((f) => `- ${f.title}`).join('\n')
  const list = candidates
    .map((c, i) => `[${i}] (${c.source}) ${c.title}${c.snippet && c.snippet !== c.title ? ` :: ${c.snippet.slice(0, 220)}` : ''}`)
    .join('\n')

  const system = `You are the Extractor for one busy reader. From today's posts you keep only the few that are real alpha for them: early, specific, useful signal that fits their focus. Cut generic news, opinion without new facts, promotions, duplicates and anything off-focus. Prefer primary sources and concrete facts (a release, a number, a round, a result).
For each kept post write a Why line: one plain sentence under ${WHY_MAX_WORDS} words saying why it matters to this reader. The reader sees the title right above it, so never repeat the title's facts or names. Say only what it changes or signals for this reader: who it threatens, what it makes possible, which trend it confirms, what to watch next. No hype words (game-changer, revolutionary, insane, huge), no emoji, no exclamation marks, no "this post".
Return JSON: {"picks":[{"i":<index>,"score":<0-100>,"why":"..."}]} with at most ${pickLimit(input.limit)} picks, best first, each index once. Only include posts scoring ${MIN_SCORE} or more.`
  const user = `Reader's focus: ${focus}
${kept ? `They kept items like:\n${kept}\n` : ''}${skipped ? `They skipped items like:\n${skipped}\n` : ''}
Posts (${candidates.length}):
${list}`
  return { system, user }
}

function parseJson(text: string): unknown {
  const body = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')
  try {
    return JSON.parse(body)
  } catch {
    // Scan balanced objects, respecting braces and escaped quotes inside strings.
    const starts: number[] = []
    const blocks: { text: string; start: number }[] = []
    let inString = false
    let escaped = false
    for (let i = 0; i < body.length; i++) {
      const ch = body[i]
      if (inString) {
        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === '"') inString = false
        continue
      }
      if (ch === '"' && starts.length) inString = true
      else if (ch === '{') starts.push(i)
      else if (ch === '}' && starts.length) {
        const start = starts.pop()!
        const block = body.slice(start, i + 1)
        if (block.includes('"picks"')) blocks.push({ text: block, start })
      }
    }
    // A model may echo an example before the actual answer. Prefer the last complete reply.
    blocks.sort((a, b) => b.start - a.start)
    for (const block of blocks) {
      try {
        const parsed = JSON.parse(block.text)
        if (Array.isArray(parsed?.picks)) return parsed
      } catch {
        // A quoted example or malformed block must not hide a valid later reply.
      }
    }
    throw new Error('no valid ranking JSON')
  }
}

// Reads the model's answer and applies the rules that do not depend on the model.
// Returns null when the answer is not the JSON we asked for, so the ranking is tried again.
//
// The rules, in order:
//   1. a pick must point at a post in the list, with a number for score and a text for why
//   2. the score is rounded and held between 0 and 100
//   3. a pick scoring under MIN_SCORE is dropped
//   4. each post is kept once: its first pick wins
//   5. picks are sorted by score, highest first; equal scores keep the model's order
//   6. at most the reader’s requested number are kept
export function parsePicks(text: string, count: number, limit?: number): Pick[] | null {
  try {
    const parsed = parseJson(text) as { picks?: unknown }
    const raw = Array.isArray(parsed) ? parsed : parsed?.picks
    if (!Array.isArray(raw)) return null
    if (raw.length === 0) return []
    const valid = raw.filter((p) => p && Number.isInteger(p.i) && p.i >= 0 && p.i < count && typeof p.why === 'string' && p.why.trim())
    const scored = valid.filter((p) => (typeof p.score === 'number' || (typeof p.score === 'string' && p.score.trim())) && Number.isFinite(Number(p.score)))
    // Picks with no score at all mean the model ignored the format. Do not guess: ask again.
    if (scored.length === 0) return null
    const seen = new Set<number>()
    return scored
      .map((p): Pick => ({
        i: p.i,
        score: Math.max(0, Math.min(100, Math.round(Number(p.score)))),
        why: String(p.why).trim().replace(/!+/g, '.'),
      }))
      .filter((p) => p.score >= MIN_SCORE)
      .filter((p) => (seen.has(p.i) ? false : (seen.add(p.i), true)))
      .sort((a, b) => b.score - a.score)
      .slice(0, pickLimit(limit))
  } catch {
    return null
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// Asks the model to rank the candidates for one reader. Tries again when the call or the answer fails.
export async function rank(
  model: Model,
  input: Ranking,
  opts: {
    attempts?: number
    wait?: (ms: number) => Promise<void>
    // Called with each raw answer of the model, so a run can keep a record of it.
    onAnswer?: (text: string) => void
  } = {},
): Promise<Pick[]> {
  const attempts = opts.attempts ?? RANK_ATTEMPTS
  const wait = opts.wait ?? sleep
  const prompt = buildPrompt(input)
  let last = ''
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await wait(3000 * attempt)
    let text: string
    try {
      text = await model(prompt)
    } catch (err) {
      if (err instanceof ModelSetupError) throw err
      last = `call: ${String(err instanceof Error ? err.message : err).slice(0, 200)}`
      continue
    }
    opts.onAnswer?.(text)
    const picks = parsePicks(text, input.candidates.length, input.limit)
    if (picks) return picks
    last = `parse: ${text.slice(0, 120)}`
  }
  throw new Error(`ranking failed: ${last}`.slice(0, 300))
}
