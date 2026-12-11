// Where the run-it-yourself version keeps things: two plain files in the folder you run it from.
//   extractor.json             your Extractor: focus, packs, sources. Yours to edit.
//   .extractor/state.json      what was read and kept, and your Keep and Skip answers.
//   .extractor/last-run.json   the record of the last run: what went in, what came out.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { packSources } from '../packs.ts'
import type { Feedback, Source } from '../types.ts'

export type Config = {
  focus: string
  packs: string[]
  sources: Source[]
  // Files of connectors you wrote, relative to this folder. See CONNECTORS.md.
  connectors?: string[]
}

export type StoredPost = { key: string; source_key: string; source: string; kind: string; title: string; url: string; snippet: string; published: string }

export type StoredAlpha = {
  key: string
  run: string
  rank: number
  title: string
  url: string
  source: string
  score: number
  why: string
  feedback?: 'keep' | 'skip'
  feedback_at?: string
}

export type State = {
  posts: StoredPost[]
  alphas: StoredAlpha[]
  // What each connector asked to remember about a source: an account id, a cursor.
  memory: Record<string, Record<string, unknown>>
  read_at: Record<string, string>
  runs: { at: string; posts_read: number; kept: number }[]
}

// Posts older than this are forgotten. What was kept, and your answers, stay.
const KEEP_POSTS_DAYS = 7

export const CONFIG_FILE = 'extractor.json'
export const STATE_FILE = join('.extractor', 'state.json')
export const DIGEST_FILE = 'digest.md'
export const RECORD_FILE = join('.extractor', 'last-run.json')

// Everything one run took in and decided. `./extract explain` prints it.
export type RunRecord = {
  at: string
  model: string
  focus: string
  sources: { name: string; kind: string; status: 'read' | 'fresh' | 'skipped' | 'failed'; posts?: number; note?: string }[]
  selection: { window_hours: number; in_window: number; already_shown: number; over_limit: number; candidates: number }
  // The Keep and Skip answers the model was shown.
  feedback: Feedback[]
  // Every post the model was given, in the order it was given. The kept ones carry rank, score and why.
  candidates: { i: number; source: string; title: string; published: string; rank?: number; score?: number; why?: string }[]
  // The exact words sent to the model, and its raw answer.
  prompt: { system: string; user: string } | null
  answer: string | null
}

export function loadConfig(dir: string): Config | null {
  const file = join(dir, CONFIG_FILE)
  if (!existsSync(file)) return null
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<Config>
  return {
    focus: typeof raw.focus === 'string' ? raw.focus : '',
    packs: Array.isArray(raw.packs) ? raw.packs.filter((p) => typeof p === 'string') : [],
    sources: Array.isArray(raw.sources) ? raw.sources.filter((s) => s && typeof s.key === 'string') : [],
    ...(Array.isArray(raw.connectors) ? { connectors: raw.connectors.filter((c) => typeof c === 'string') } : {}),
  }
}

export function saveConfig(dir: string, config: Config) {
  writeFileSync(join(dir, CONFIG_FILE), `${JSON.stringify(config, null, 2)}\n`)
}

export function loadState(dir: string): State {
  const file = join(dir, STATE_FILE)
  const empty: State = { posts: [], alphas: [], memory: {}, read_at: {}, runs: [] }
  if (!existsSync(file)) return empty
  return { ...empty, ...(JSON.parse(readFileSync(file, 'utf8')) as Partial<State>) }
}

export function saveState(dir: string, state: State, now = new Date()) {
  const cutoff = now.getTime() - KEEP_POSTS_DAYS * 24 * 3600_000
  const posts = state.posts.filter((p) => new Date(p.published).getTime() > cutoff)
  const file = join(dir, STATE_FILE)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ ...state, posts, runs: state.runs.slice(-60) }, null, 1)}\n`)
}

export function saveRecord(dir: string, record: RunRecord) {
  const file = join(dir, RECORD_FILE)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(record, null, 1)}\n`)
}

export function loadRecord(dir: string): RunRecord | null {
  const file = join(dir, RECORD_FILE)
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as RunRecord) : null
}

// Every source of this Extractor: the ones its packs bring, then the ones added by hand.
export function allSources(config: Config): Source[] {
  const seen = new Set<string>()
  const out: Source[] = []
  for (const s of [...packSources(config.packs), ...config.sources]) {
    if (seen.has(s.key)) continue
    seen.add(s.key)
    out.push(s)
  }
  return out
}
