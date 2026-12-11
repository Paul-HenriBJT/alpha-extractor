// Run your own Extractor from a terminal. Start with: ./extract help
import { writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readAll, readContext, recognise } from './connect.ts'
import type { Connector } from './connect.ts'
import { BUILT_IN } from './connectors/index.ts'
import { extract } from './extract.ts'
import { digestMarkdown, digestText } from './local/digest.ts'
import { allSources, CONFIG_FILE, DIGEST_FILE, loadConfig, loadRecord, loadState, RECORD_FILE, saveConfig, saveRecord, saveState } from './local/store.ts'
import type { Config, RunRecord, StoredAlpha, StoredPost } from './local/store.ts'
import { describeModel, modelFromEnv } from './models/index.ts'
import { DEFAULT_PACKS, defaultFocus, PACKS } from './packs.ts'
import { buildPrompt, FEEDBACK_MEMORY, MAX_KEPT, MIN_SCORE, ModelSetupError } from './rank.ts'
import { MAX_CANDIDATES, select, WINDOW_HOURS } from './select.ts'
import type { Feedback } from './types.ts'

const dir = process.cwd()
const say = (line = '') => process.stderr.write(`${line}\n`)

class Stop extends Error {}
const stop = (message: string): never => {
  throw new Stop(message)
}

const HELP = `Alpha Extract: your own Extractor.

  ./extract init [--pack ai,startups] [--focus "what counts as alpha for you"]
  ./extract add <site, @handle or r/subreddit> ...
  ./extract remove <source name or key>
  ./extract focus "what counts as alpha for you"
  ./extract sources          the sources it reads
  ./extract packs            the ready-made packs
  ./extract connectors       the kinds of source it can read, and what it takes from each
  ./extract run              read, rank, write today's Digest (at most ${MAX_KEPT} items)
  ./extract run --prompt     show exactly what the model would be asked, and stop
  ./extract explain          what went into the last run, and what was kept or cut
  ./extract keep <n>         item n of the last Digest was alpha
  ./extract skip <n>         item n of the last Digest was not

How it decides: ALGORITHM.md. How to connect any source: CONNECTORS.md.
The model that ranks is yours. Claude by default: run \`ant auth login\` or set ANTHROPIC_API_KEY.
Any OpenAI-style server works too: set OPENAI_BASE_URL and EXTRACTOR_MODEL. See README.md.`

function flags(args: string[]) {
  const out: { _: string[]; [k: string]: string | boolean | string[] } = { _: [] }
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (!a.startsWith('--')) out._.push(a)
    else if (i + 1 < args.length && !args[i + 1].startsWith('--')) out[a.slice(2)] = args[++i]
    else out[a.slice(2)] = true
  }
  return out
}

function config(): Config {
  return loadConfig(dir) ?? stop(`No ${CONFIG_FILE} here yet. Start with: ./extract init`)
}

// The connectors for this folder: the ones you wrote, then the ones that come with the Extractor.
// Yours are asked first, and one of yours replaces a built-in of the same kind.
async function connectorsFor(c: Config | null): Promise<Connector[]> {
  const mine: Connector[] = []
  for (const path of c?.connectors ?? []) {
    const file = isAbsolute(path) ? path : join(dir, path)
    let loaded: { default?: unknown }
    try {
      loaded = await import(pathToFileURL(file).href)
    } catch (err) {
      loaded = stop(`Could not load the connector ${path}: ${err instanceof Error ? err.message : err}`)
    }
    for (const made of [loaded.default].flat() as Partial<Connector>[]) {
      if (!made || typeof made.kind !== 'string' || typeof made.read !== 'function') {
        stop(`${path} must export a connector by default: an object with at least "kind" and "read". See CONNECTORS.md.`)
      }
      mine.push({ name: made.kind!, about: '', takes: 'Not stated by this connector.', ...made } as Connector)
    }
  }
  return [...mine, ...BUILT_IN]
}

function init(args: string[]) {
  const f = flags(args)
  if (loadConfig(dir) && !f.force) stop(`${CONFIG_FILE} already exists. Edit it, or pass --force to start over.`)
  const focus = typeof f.focus === 'string' ? f.focus.trim() : ''
  const asked = typeof f.pack === 'string' ? f.pack.split(',').map((p) => p.trim()).filter(Boolean) : null
  for (const p of asked ?? []) if (!PACKS.some((k) => k.id === p)) stop(`No pack called "${p}". See: ./extract packs`)
  // With a focus and no pack you start empty and add your own sources. With neither you get the default packs.
  const packs = asked ?? (focus ? [] : DEFAULT_PACKS)
  const made: Config = { focus, packs, sources: [] }
  saveConfig(dir, made)
  say(`Wrote ${CONFIG_FILE}: ${allSources(made).length} sources from ${packs.length ? `packs ${packs.join(', ')}` : 'no pack'}.`)
  if (!allSources(made).length) say('Add your sources next: ./extract add <site, @handle or r/subreddit>')
  else say('Next: ./extract run')
}

async function add(args: string[]) {
  const c = config()
  if (!args.length) stop('Say what to add: ./extract add <site, @handle or r/subreddit>')
  const connectors = await connectorsFor(c)
  const have = new Set(allSources(c).map((s) => s.key))
  for (const input of args) {
    const res = await recognise(input, connectors)
    if (!res.ok) say(`${input}: ${res.error}`)
    else if (have.has(res.source.key)) say(`${res.source.name}: already there.`)
    else {
      c.sources.push(res.source)
      have.add(res.source.key)
      say(`Added ${res.source.name} (${res.source.kind}).`)
    }
  }
  saveConfig(dir, c)
}

function remove(args: string[]) {
  const c = config()
  const what = args.join(' ').trim().toLowerCase()
  if (!what) stop('Say what to remove: ./extract remove <source name or key>')
  const before = c.sources.length
  c.sources = c.sources.filter((s) => s.key.toLowerCase() !== what && s.name.toLowerCase() !== what)
  if (c.sources.length === before) stop(`No added source called "${what}". Sources that come from a pack leave with the pack: edit "packs" in ${CONFIG_FILE}.`)
  saveConfig(dir, c)
  say('Removed.')
}

function setFocus(args: string[]) {
  const c = config()
  const focus = args.join(' ').trim()
  if (!focus) stop('Say what counts as alpha for you: ./extract focus "..."')
  saveConfig(dir, { ...c, focus })
  say('Focus saved.')
}

function listSources() {
  const all = allSources(config())
  for (const s of all) console.log(`${s.kind.padEnd(6)} ${s.name}`)
  say(`${all.length} sources.`)
}

function listPacks() {
  for (const p of PACKS) console.log(`${p.id.padEnd(10)} ${p.name}: ${p.sources.length} sources. ${p.topics}`)
}

async function listConnectors() {
  for (const c of await connectorsFor(loadConfig(dir))) {
    console.log(`${c.kind}: ${c.name}`)
    if (c.about) console.log(`  ${c.about}`)
    console.log(`  Takes: ${c.takes}`)
    if (c.needs?.length) console.log(`  Needs: ${c.needs.join(', ')}`)
    console.log()
  }
}

async function run(args: string[]) {
  const f = flags(args)
  const c = config()
  const sources = allSources(c)
  if (!sources.length) stop('No sources yet. Add one: ./extract add <site, @handle or r/subreddit>')
  const focus = c.focus.trim() || defaultFocus(c.packs)
  if (!focus) stop('Say what counts as alpha for you: ./extract focus "..."')

  // 1. Read: every source, through its connector.
  const now = new Date()
  const state = loadState(dir)
  const connectors = await connectorsFor(c)
  say(`Reading ${sources.length} sources...`)
  const results = await readAll(sources, {
    connectors,
    ctx: readContext({ now, env: process.env, memory: (s) => (state.memory[s.key] ??= {}) }),
    lastRead: (s) => (state.read_at[s.key] ? new Date(state.read_at[s.key]) : null),
  })
  const known = new Set(state.posts.map((p) => p.key))
  const read: RunRecord['sources'] = []
  for (const r of results) {
    const s = r.source
    if (r.status !== 'read') {
      read.push({ name: s.name, kind: s.kind, status: r.status, ...(r.status === 'skipped' ? { note: r.reason } : r.status === 'failed' ? { note: r.error } : {}) })
      continue
    }
    for (const it of r.items) {
      const published = isNaN(it.published.getTime()) ? now : it.published
      if (published.getTime() > now.getTime() + 3600_000) continue
      const key = `${s.key}|${it.guid}`
      if (known.has(key)) continue
      known.add(key)
      const post: StoredPost = { key, source_key: s.key, source: s.name, kind: s.kind, title: it.title, url: it.url, snippet: it.snippet, published: published.toISOString() }
      state.posts.push(post)
    }
    state.read_at[s.key] = now.toISOString()
    read.push({ name: s.name, kind: s.kind, status: 'read', posts: r.items.length })
  }
  saveState(dir, state, now)
  const skipped = read.filter((r) => r.status === 'skipped')
  for (const note of new Set(skipped.map((r) => r.note))) {
    const group = skipped.filter((r) => r.note === note)
    const names = [...new Set(group.map((r) => connectors.find((k) => k.kind === r.kind)?.name ?? r.kind))].join(', ')
    say(`${group.length} skipped (${names}): ${note}.`)
  }
  const failed = read.filter((r) => r.status === 'failed')
  if (failed.length) say(`Could not read ${failed.length}: ${failed.slice(0, 6).map((r) => `${r.name}: ${r.note}`).join('; ')}${failed.length > 6 ? '; ...' : ''}`)

  // 2. Select and 3. Rank: the algorithm.
  const mine = new Set(sources.map((s) => s.key))
  const posts = state.posts.filter((p) => mine.has(p.source_key)).map((p) => ({ ...p, published: new Date(p.published) }))
  const postsRead = posts.filter((p) => p.published.getTime() > now.getTime() - WINDOW_HOURS * 3600_000).length
  const shownKeys = new Set(state.alphas.map((a) => a.key))
  const shown = (p: { key: string }) => shownKeys.has(p.key)
  const feedback: Feedback[] = state.alphas
    .filter((a) => a.feedback)
    .sort((a, b) => String(b.feedback_at).localeCompare(String(a.feedback_at)))
    .slice(0, FEEDBACK_MEMORY)
    .map((a) => ({ title: a.title, feedback: a.feedback! }))

  if (f.prompt) {
    const { candidates } = select(posts, { now, shown })
    const prompt = buildPrompt({ focus, feedback, candidates })
    console.log(`--- instructions ---\n${prompt.system}\n\n--- today ---\n${prompt.user}`)
    return
  }

  const { model, label } = await modelFromEnv()
  say(`${postsRead.toLocaleString('en-US')} posts in the last ${WINDOW_HOURS} hours. Ranking with ${label}...`)
  const out = await extract({ model, focus, feedback, posts, shown, now })

  const runId = now.toISOString()
  const alphas: StoredAlpha[] = out.alphas.map((a) => ({
    key: a.post.key,
    run: runId,
    rank: a.rank,
    title: a.post.title,
    url: a.post.url,
    source: a.post.source,
    score: a.score,
    why: a.why,
  }))
  state.alphas.push(...alphas)
  state.runs.push({ at: runId, posts_read: postsRead, kept: alphas.length })
  saveState(dir, state, now)
  writeFileSync(join(dir, DIGEST_FILE), digestMarkdown(alphas, postsRead, now))

  const keptBy = new Map(out.alphas.map((a) => [a.post.key, a]))
  const sel = out.selection
  saveRecord(dir, {
    at: runId,
    model: label,
    focus,
    sources: read,
    selection: { window_hours: sel.windowHours, in_window: sel.inWindow, already_shown: sel.alreadyShown, over_limit: sel.overLimit, candidates: sel.candidates.length },
    feedback,
    candidates: sel.candidates.map((p, i) => {
      const kept = keptBy.get(p.key)
      return { i, source: p.source, title: p.title, published: p.published.toISOString(), ...(kept ? { rank: kept.rank, score: kept.score, why: kept.why } : {}) }
    }),
    prompt: out.prompt,
    answer: out.answer,
  })

  console.log(digestText(alphas, postsRead, now))
  say(`Saved to ${DIGEST_FILE}. See what went in and what was cut: ./extract explain`)
  if (alphas.length) say('Teach it: ./extract keep <n> or ./extract skip <n>')
}

function explain(args: string[]) {
  const f = flags(args)
  const r = loadRecord(dir) ?? stop('No run to explain yet. Run one first: ./extract run')
  const count = (status: string) => r.sources.filter((s) => s.status === status).length
  const kept = r.candidates.filter((c) => c.rank).sort((a, b) => a.rank! - b.rank!)
  const cut = r.candidates.filter((c) => !c.rank)
  const keeps = r.feedback.filter((x) => x.feedback === 'keep').length
  const s = r.selection
  const lines = [
    `Run of ${r.at.slice(0, 16).replace('T', ' ')} UTC, ranked by ${r.model}.`,
    '',
    `1. Read    ${r.sources.length} sources: ${count('read')} read, ${count('fresh')} read recently, ${count('skipped')} skipped, ${count('failed')} failed.`,
    `2. Select  ${s.in_window} posts in the last ${s.window_hours} hours. ${s.already_shown} already shown to you, ${s.over_limit} over the limit of ${MAX_CANDIDATES} (the oldest). ${s.candidates} went to the model.`,
    `3. Rank    The model kept ${kept.length} of ${s.candidates}. ${cut.length} were cut.`,
    '',
    'What the model was given:',
    `  Your focus: ${r.focus}`,
    `  Your answers: ${keeps} Keep and ${r.feedback.length - keeps} Skip (the titles only).`,
    `  For each post: its source, its title, and up to 220 characters of its text. Nothing else.`,
    '',
    `Kept (a score of ${MIN_SCORE} or more, highest first, at most ${MAX_KEPT}):`,
    ...(kept.length ? kept.map((c) => `  ${String(c.rank).padStart(2)}. [${c.score}] (${c.source}) ${c.title}\n        Why: ${c.why}`) : ['  Nothing.']),
    '',
    `Cut (${cut.length}):`,
    ...(f.all ? cut : cut.slice(0, 15)).map((c) => `      (${c.source}) ${c.title}`),
    ...(cut.length > 15 && !f.all ? [`      ... and ${cut.length - 15} more: ./extract explain --all`] : []),
    '',
    `The exact words sent to the model, and its raw answer, are in ${RECORD_FILE}.`,
  ]
  console.log(lines.join('\n'))
}

function answer(kind: 'keep' | 'skip', args: string[]) {
  const state = loadState(dir)
  const last = state.runs.at(-1)
  if (!last) stop('No Digest yet. Run one first: ./extract run')
  const numbers = args.map((a) => Number(a)).filter((n) => Number.isInteger(n) && n > 0)
  if (!numbers.length) stop(`Say which item: ./extract ${kind} <n>`)
  for (const n of numbers) {
    const alpha = state.alphas.find((a) => a.run === last!.at && a.rank === n)
    if (!alpha) {
      say(`The last Digest has no item ${n}.`)
      continue
    }
    alpha.feedback = kind
    alpha.feedback_at = new Date().toISOString()
    say(`${kind === 'keep' ? 'Keep' : 'Skip'}: ${alpha.title}`)
  }
  saveState(dir, state)
}

async function main() {
  try {
    process.loadEnvFile?.(join(dir, '.env'))
  } catch {
    // No .env file. Keys can also come from the shell.
  }
  const [cmd, ...args] = process.argv.slice(2)
  switch (cmd) {
    case 'init':
      return init(args)
    case 'add':
      return add(args)
    case 'remove':
      return remove(args)
    case 'focus':
      return setFocus(args)
    case 'sources':
      return listSources()
    case 'packs':
      return listPacks()
    case 'connectors':
      return listConnectors()
    case 'run':
      return run(args)
    case 'explain':
      return explain(args)
    case 'keep':
    case 'skip':
      return answer(cmd, args)
    case 'model': {
      const m = describeModel()
      return console.log(`${m.provider}${m.model ? `: ${m.model}` : ''}`)
    }
    default:
      console.log(HELP)
  }
}

main().catch((err) => {
  if (err instanceof Stop || err instanceof ModelSetupError) say(err.message)
  else say(err instanceof Error ? (err.stack ?? err.message) : String(err))
  process.exitCode = 1
})
