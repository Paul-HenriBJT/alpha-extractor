import { XMLParser } from 'fast-xml-parser'
import type { Item, Source } from './types.ts'

const UA = 'Mozilla/5.0 (compatible; AlphaExtract/1.0; +https://alpha-extract.nanocorp.app)'
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text' })

async function get(url: string, timeoutMs = 9000, headers: Record<string, string> = {}) {
  return fetch(url, {
    headers: { 'User-Agent': UA, Accept: '*/*', ...headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  })
}

function text(v: unknown): string {
  if (v == null) return ''
  if (typeof v === 'string') return v
  if (typeof v === 'number') return String(v)
  if (Array.isArray(v)) return text(v[0])
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    if ('#text' in o) return text(o['#text'])
  }
  return ''
}

// Strips markup from a title or a summary and cuts it to length.
export function clean(html: string, max = 400): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&mdash;/g, '-')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function linkOf(entry: Record<string, unknown>): string {
  const l = entry.link
  if (typeof l === 'string') return l
  const arr = Array.isArray(l) ? l : l ? [l] : []
  for (const x of arr) {
    if (typeof x === 'string') return x
    const o = x as Record<string, string>
    if (o['@_href'] && (!o['@_rel'] || o['@_rel'] === 'alternate')) return o['@_href']
  }
  const first = arr[0] as Record<string, string> | undefined
  return first?.['@_href'] ?? text(entry.guid)
}

// Reads an RSS, Atom or RDF feed. Returns null when the text is not a feed.
export function parseFeed(xml: string): { title: string; items: Item[] } | null {
  let doc: Record<string, any>
  try {
    doc = parser.parse(xml)
  } catch {
    return null
  }
  const channel = doc?.rss?.channel ?? doc?.['rdf:RDF']?.channel
  const rawEntries = doc?.rss?.channel?.item ?? doc?.['rdf:RDF']?.item ?? doc?.feed?.entry
  if (!channel && !doc?.feed) return null
  const entries: Record<string, unknown>[] = Array.isArray(rawEntries) ? rawEntries : rawEntries ? [rawEntries] : []
  const title = clean(text(channel?.title ?? doc?.feed?.title), 120)
  const items: Item[] = []
  for (const e of entries.slice(0, 60)) {
    const t = clean(text(e.title), 260).replace(/\s*\([^()]{2,80}\/[^()]{2,80}\)\s*$/, '').slice(0, 220)
    const url = linkOf(e)
    if (!t || !url) continue
    const date = text(e.pubDate ?? e.published ?? e.updated ?? e['dc:date'])
    const published = date ? new Date(date) : new Date(NaN)
    const body = text(e.description ?? e.summary ?? e.content ?? e['content:encoded'])
    items.push({
      guid: (text(e.guid ?? e.id) || url).slice(0, 500),
      title: t,
      url,
      snippet: clean(body, 400),
      published,
    })
  }
  return { title, items }
}

// --- Checking a source someone pasted --------------------------------------------

export type CheckResult = { ok: true; source: Source } | { ok: false; error: string }

const X_RE = /^(?:@|(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/)([A-Za-z0-9_]{1,15})\/?$/
const SUB_RE = /^(?:\/?r\/|(?:https?:\/\/)?(?:www\.|old\.)?reddit\.com\/r\/)([A-Za-z0-9_]{2,21})\/?$/

// Turns what someone pasted (an X handle, a subreddit, a site address) into a Source.
// For a site it finds the feed, so any site with a feed works.
export async function checkSource(input: string): Promise<CheckResult> {
  const raw = input.trim()
  if (!raw) return { ok: false, error: 'Paste an X handle, a site, a newsletter or a subreddit.' }

  const xm = raw.match(X_RE)
  if (xm) {
    const handle = xm[1]
    return { ok: true, source: { key: `x:${handle.toLowerCase()}`, kind: 'x', name: `@${handle}`, url: `https://x.com/${handle}` } }
  }

  const sm = raw.match(SUB_RE)
  if (sm) {
    const name = sm[1]
    return {
      ok: true,
      source: {
        key: `reddit:${name.toLowerCase()}`,
        kind: 'reddit',
        name: `r/${name}`,
        url: `https://www.reddit.com/r/${name}/`,
        feed_url: `https://www.reddit.com/r/${name}/top/.rss?t=day`,
      },
    }
  }

  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    if (!url.hostname.includes('.')) throw new Error('bad host')
  } catch {
    return { ok: false, error: 'We could not read this source. Check the address.' }
  }

  const feed = await discoverFeed(url.toString())
  if (!feed) return { ok: false, error: 'We could not read this source. Check the address.' }
  const host = url.hostname.replace(/^www\./, '')
  const isHn = host === 'news.ycombinator.com' || host === 'hnrss.org'
  return {
    ok: true,
    source: {
      key: `${isHn ? 'hn' : 'rss'}:${feed.feedUrl}`,
      kind: isHn ? 'hn' : 'rss',
      name: feed.title || host,
      url: url.origin + (url.pathname === '/' ? '/' : url.pathname),
      feed_url: feed.feedUrl,
    },
  }
}

async function tryFeed(u: string): Promise<{ feedUrl: string; title: string } | null> {
  try {
    const res = await get(u, 7000)
    if (!res.ok) return null
    const body = await res.text()
    if (!/<(rss|feed|rdf:RDF)[\s>]/i.test(body.slice(0, 2000))) return null
    const parsed = parseFeed(body)
    if (!parsed) return null
    return { feedUrl: res.url || u, title: parsed.title }
  } catch {
    return null
  }
}

// Finds the feed of a page: the page itself, a feed it links to, or one of the usual addresses.
export async function discoverFeed(pageUrl: string): Promise<{ feedUrl: string; title: string } | null> {
  const u = new URL(pageUrl)
  if (u.hostname.replace(/^www\./, '') === 'news.ycombinator.com') {
    return { feedUrl: 'https://hnrss.org/frontpage?points=100', title: 'Hacker News front page' }
  }
  let res: Response
  try {
    res = await get(pageUrl, 8000)
  } catch {
    return null
  }
  if (!res.ok) return null
  const body = await res.text()
  const head = body.slice(0, 3000)
  if (/<(rss|feed|rdf:RDF)[\s>]/i.test(head)) {
    const parsed = parseFeed(body)
    if (parsed) return { feedUrl: res.url || pageUrl, title: parsed.title }
  }
  const links = [...body.matchAll(/<link[^>]+>/gi)].map((m) => m[0])
  for (const tag of links) {
    if (!/rel=["']?alternate/i.test(tag) || !/(rss|atom)\+xml/i.test(tag)) continue
    const href = tag.match(/href=["']([^"']+)["']/i)?.[1]
    if (!href) continue
    const found = await tryFeed(new URL(href.replace(/&amp;/g, '&'), res.url || pageUrl).toString())
    if (found) return found
  }
  for (const path of ['/feed', '/rss', '/rss.xml', '/feed.xml', '/atom.xml', '/index.xml']) {
    const found = await tryFeed(new URL(path, u.origin).toString())
    if (found) return found
  }
  return null
}

// --- Reading a source ------------------------------------------------------------

// Reads a feed address and returns its posts.
export async function readFeed(feedUrl: string | null | undefined): Promise<Item[]> {
  if (!feedUrl) throw new Error('no feed address')
  const res = await get(feedUrl, 10000)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const parsed = parseFeed(await res.text())
  if (!parsed) throw new Error('not a feed')
  return parsed.items
}

// Reads a subreddit's top posts of the day. Falls back to its feed when Reddit refuses the JSON.
export async function readReddit(name: string, feedUrl?: string | null): Promise<Item[]> {
  const res = await get(`https://www.reddit.com/r/${name}/top.json?t=day&limit=15`, 9000, { Accept: 'application/json' })
  if (res.ok) {
    const body = await res.json()
    return (body?.data?.children ?? []).map((c: any) => ({
      guid: c.data.id,
      title: clean(c.data.title, 220),
      url: `https://www.reddit.com${c.data.permalink}`,
      snippet: clean(c.data.selftext ?? '', 400),
      published: new Date(c.data.created_utc * 1000),
    }))
  }
  return readFeed(feedUrl)
}

// Reads any source that needs no key: a feed, Hacker News, a subreddit.
export async function readSource(source: Source): Promise<Item[]> {
  if (source.kind === 'x') throw new Error('X accounts are read with readXAccount and an X API token')
  if (source.kind === 'reddit') return readReddit(source.key.replace(/^reddit:/, ''), source.feed_url)
  return readFeed(source.feed_url)
}

// --- X, through the official X API and your own token -----------------------------

export type XUser = { id: string; username: string }

// Looks up X accounts by handle, up to 100 per call.
export async function lookupXUsers(handles: string[], token: string): Promise<XUser[]> {
  const res = await get(`https://api.x.com/2/users/by?usernames=${encodeURIComponent(handles.join(','))}`, 10000, {
    Authorization: `Bearer ${token}`,
  })
  if (!res.ok) throw new Error(`X lookup HTTP ${res.status}`)
  const body = await res.json()
  return (body?.data ?? []).map((u: any) => ({ id: String(u.id), username: String(u.username) }))
}

// Reads one account's own posts since a time: no reposts, no replies, at most 10.
export async function readXAccount(user: XUser, token: string, since: Date): Promise<Item[]> {
  const url = `https://api.x.com/2/users/${user.id}/tweets?max_results=10&exclude=retweets,replies&start_time=${since.toISOString()}&tweet.fields=created_at,note_tweet`
  const res = await get(url, 10000, { Authorization: `Bearer ${token}` })
  if (!res.ok) throw new Error(`X HTTP ${res.status}`)
  const body = await res.json()
  return (body?.data ?? []).map((t: any) => {
    const full = clean(t.note_tweet?.text ?? t.text ?? '', 600)
    return {
      guid: t.id,
      title: full.length > 140 ? `${full.slice(0, 137).trimEnd()}...` : full,
      url: `https://x.com/${user.username}/status/${t.id}`,
      snippet: full,
      published: new Date(t.created_at),
    }
  })
}
