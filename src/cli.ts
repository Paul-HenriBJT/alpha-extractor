// Run your own Extractor from a terminal. Start with: ./extract help
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { extract } from './extract.ts'
import { digestMarkdown, digestText } from './local/digest.ts'
import { allSources, CONFIG_FILE, DIGEST_FILE, loadConfig, loadState, saveConfig, saveState } from './local/store.ts'
import type { Config, State, StoredAlpha, StoredPost } from './local/store.ts'
import { describeModel, modelFromEnv } from './models/index.ts'
import { DEFAULT_PACKS, defaultFocus, PACKS } from './packs.ts'
import { buildPrompt, FEEDBACK_MEMORY, MAX_KEPT, ModelSetupError } from './rank.ts'
import { checkSource, lookupXUsers, readSource, readXAccount } from './read.ts'
import { FRESH_HOURS, selectCandidates, WINDOW_HOURS } from './select.ts'
import type { Feedback, Item, Source } from './types.ts'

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
  ./extract run              read, rank, write today's Digest (at most ${MAX_KEPT} items)
  ./extract run --prompt     show exactly what the model would be asked, and stop
  ./extract keep <n>         item n of the last Digest was alpha
  ./extract skip <n>         item n of the last Digest was not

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
  const have = new Set(allSources(c).map((s) => s.key))
  for (const input of args) {
    const res = await checkSource(input)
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

// Reads every source and adds the new posts to the state. Returns what could not be read.
async function read(sources: Source[], state: State, now: Date): Promise<string[]> {
  const failed: string[] = []
  const known = new Set(state.posts.map((p) => p.key))
  const keep = (s: Source, items: Item[]) => {
    for (const it of items) {
      const published = isNaN(it.published.getTime()) ? now : it.published
      if (published.getTime() > now.getTime() + 3600_000) continue
      const key = `${s.key}|${it.guid}`
      if (known.has(key)) continue
      known.add(key)
      const post: StoredPost = { key, source_key: s.key, source: s.name, kind: s.kind, title: it.title, url: it.url, snippet: it.snippet, published: published.toISOString() }
      state.posts.push(post)
    }
    state.read_at[s.key] = now.toISOString()
  }
  const fail = (s: Source, err: unknown) => failed.push(`${s.name}: ${err instanceof Error ? err.message : 'read failed'}`)

  const queue = sources.filter((s) => s.kind !== 'x')
  const worker = async () => {
    for (let s = queue.shift(); s; s = queue.shift()) {
      try {
        keep(s, await readSource(s))
      } catch (err) {
        fail(s, err)
      }
    }
  }

  const x = async () => {
    const accounts = sources.filter((s) => s.kind === 'x')
    if (!accounts.length) return
    const token = process.env.X_BEARER_TOKEN
    if (!token) {
      say(`${accounts.length} X accounts skipped. To read them, set X_BEARER_TOKEN to your own X API token (X bills each post read).`)
      return
    }
    // X bills per post, so each account is read at most once in FRESH_HOURS.
    const stale = accounts.filter((s) => {
      const at = state.read_at[s.key]
      return !at || now.getTime() - new Date(at).getTime() > FRESH_HOURS * 3600_000
    })
    const unknown = stale.filter((s) => !state.x_users[s.key])
    for (let i = 0; i < unknown.length; i += 100) {
      const batch = unknown.slice(i, i + 100)
      try {
        for (const u of await lookupXUsers(batch.map((s) => s.key.replace(/^x:/, '')), token)) {
          state.x_users[`x:${u.username.toLowerCase()}`] = u
        }
      } catch (err) {
        for (const s of batch) fail(s, err)
      }
    }
    const since = new Date(now.getTime() - WINDOW_HOURS * 3600_000)
    await Promise.all(
      stale.map(async (s) => {
        const user = state.x_users[s.key]
        if (!user) return failed.some((f) => f.startsWith(`${s.name}:`)) || fail(s, new Error('X account not found'))
        try {
          keep(s, await readXAccount(user, token, since))
        } catch (err) {
          fail(s, err)
        }
      }),
    )
  }

  await Promise.all([x(), ...Array.from({ length: 8 }, worker)])
  return failed
}

async function run(args: string[]) {
  const f = flags(args)
  const c = config()
  const sources = allSources(c)
  if (!sources.length) stop('No sources yet. Add one: ./extract add <site, @handle or r/subreddit>')
  const focus = c.focus.trim() || defaultFocus(c.packs)
  if (!focus) stop('Say what counts as alpha for you: ./extract focus "..."')

  const now = new Date()
  const state = loadState(dir)
  say(`Reading ${sources.length} sources...`)
  const failed = await read(sources, state, now)
  saveState(dir, state, now)
  if (failed.length) say(`Could not read ${failed.length}: ${failed.slice(0, 6).join('; ')}${failed.length > 6 ? '; ...' : ''}`)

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
    const candidates = selectCandidates(posts, { now, shown })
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

  console.log(digestText(alphas, postsRead, now))
  say(`Saved to ${DIGEST_FILE}.${alphas.length ? ' Teach it: ./extract keep <n> or ./extract skip <n>' : ''}`)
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
    case 'run':
      return run(args)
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
