// How any source connects to the Extractor.
//
// A connector does two things: it recognises what someone pasted, and it reads posts.
// Whatever the source is (a feed, an API, a mailbox, a database), it must hand back posts
// in one shape, Item, with five fields. The algorithm never sees anything else.
import { FRESH_HOURS, WINDOW_HOURS } from './select.ts'
import type { Item, Source } from './types.ts'

export type ReadContext = {
  now: Date
  // The start of the normal window. Older posts are welcome, but the algorithm may not use them.
  since: Date
  // Settings and keys. When you run it yourself this is your environment.
  env: Record<string, string | undefined>
  // A small note the connector may keep for a source between runs: an account id, a cursor. Plain JSON.
  memory: (source: Source) => Record<string, unknown>
}

export type Connector = {
  // The kind of source it reads. Stored on every Source it creates.
  kind: string
  // A short name, and one sentence on what it connects to.
  name: string
  about: string
  // What it takes from each post, in plain words. It is printed by `./extract connectors`,
  // so nobody has to read code to know what data goes in.
  takes: string
  // Settings it cannot work without, such as an API token. Without them its sources are skipped.
  needs?: string[]
  // True when each read costs money. Then a source is read at most once in FRESH_HOURS.
  metered?: boolean
  // Says whether what someone pasted (an address, a handle) is one of its sources.
  recognise?: (input: string, ctx: ReadContext) => Source | null | Promise<Source | null>
  // Reads one source and returns its recent posts.
  read: (source: Source, ctx: ReadContext) => Promise<Item[]>
  // Optional: reads several sources in one go, for a service that has a batch call.
  readMany?: (sources: Source[], ctx: ReadContext) => Promise<Map<string, Item[] | Error>>
}

export type CheckResult = { ok: true; source: Source } | { ok: false; error: string }

export type ReadResult =
  | { source: Source; status: 'read'; items: Item[] }
  // A metered source that was read less than FRESH_HOURS ago.
  | { source: Source; status: 'fresh' }
  // The connector misses a setting it needs.
  | { source: Source; status: 'skipped'; reason: string }
  | { source: Source; status: 'failed'; error: string }

export function readContext(opts: Partial<ReadContext> = {}): ReadContext {
  const now = opts.now ?? new Date()
  const notes = new Map<string, Record<string, unknown>>()
  return {
    now,
    since: opts.since ?? new Date(now.getTime() - WINDOW_HOURS * 3600_000),
    env: opts.env ?? (typeof process === 'undefined' ? {} : process.env),
    memory:
      opts.memory ??
      ((s) => {
        if (!notes.has(s.key)) notes.set(s.key, {})
        return notes.get(s.key)!
      }),
  }
}

// Asks each connector, in order, whether it knows what was pasted. The first one that does wins.
export async function recognise(input: string, connectors: Connector[], ctx: ReadContext = readContext()): Promise<CheckResult> {
  const raw = input.trim()
  if (!raw) return { ok: false, error: 'Paste an X handle, a site, a newsletter or a subreddit.' }
  for (const connector of connectors) {
    if (!connector.recognise) continue
    try {
      const source = await connector.recognise(raw, ctx)
      if (source) return { ok: true, source }
    } catch {
      // This connector could not tell. Ask the next one.
    }
  }
  return { ok: false, error: 'We could not read this source. Check the address.' }
}

const message = (err: unknown) => (err instanceof Error ? err.message : 'read failed').slice(0, 200)

// Reads every source through its connector and says what happened to each.
// Nothing is decided here about which posts matter: this step only collects.
export async function readAll(
  sources: Source[],
  opts: {
    connectors: Connector[]
    ctx?: ReadContext
    // When a source was last read, so a metered one is not paid for twice in FRESH_HOURS.
    lastRead?: (source: Source) => Date | null | undefined
    concurrency?: number
    onResult?: (result: ReadResult) => void | Promise<void>
  },
): Promise<ReadResult[]> {
  const ctx = opts.ctx ?? readContext()
  const results = new Map<string, ReadResult>()
  const done = async (result: ReadResult) => {
    results.set(result.source.key, result)
    await opts.onResult?.(result)
  }

  const single: { source: Source; connector: Connector }[] = []
  const batched = new Map<Connector, Source[]>()
  for (const source of sources) {
    const connector = opts.connectors.find((c) => c.kind === source.kind)
    if (!connector) {
      await done({ source, status: 'failed', error: `no connector for "${source.kind}"` })
      continue
    }
    const missing = (connector.needs ?? []).filter((name) => !ctx.env[name])
    if (missing.length) {
      await done({ source, status: 'skipped', reason: `set ${missing.join(' and ')}` })
      continue
    }
    const last = connector.metered ? opts.lastRead?.(source) : null
    if (last && ctx.now.getTime() - last.getTime() < FRESH_HOURS * 3600_000) {
      await done({ source, status: 'fresh' })
      continue
    }
    if (connector.readMany) batched.set(connector, [...(batched.get(connector) ?? []), source])
    else single.push({ source, connector })
  }

  const batches = [...batched].map(async ([connector, group]) => {
    let out: Map<string, Item[] | Error>
    try {
      out = await connector.readMany!(group, ctx)
    } catch (err) {
      out = new Map(group.map((s) => [s.key, err instanceof Error ? err : new Error('read failed')]))
    }
    for (const source of group) {
      const got = out.get(source.key)
      if (Array.isArray(got)) await done({ source, status: 'read', items: got })
      else await done({ source, status: 'failed', error: message(got ?? new Error('no result')) })
    }
  })
  const worker = async () => {
    for (let job = single.shift(); job; job = single.shift()) {
      let items: Item[]
      try {
        items = await job.connector.read(job.source, ctx)
      } catch (err) {
        await done({ source: job.source, status: 'failed', error: message(err) })
        continue
      }
      await done({ source: job.source, status: 'read', items })
    }
  }
  await Promise.all([...batches, ...Array.from({ length: opts.concurrency ?? 8 }, worker)])
  return sources.map((s) => results.get(s.key)!)
}
