// Any site with a feed: blogs, newsletters, news sites, podcasts. RSS, Atom and RDF.
import { XMLParser } from 'fast-xml-parser'
import type { Connector } from '../connect.ts'
import type { Item, Source } from '../types.ts'
import { clean, get } from './http.ts'

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text' })

// The most entries taken from one feed in one read.
export const FEED_MAX_ENTRIES = 60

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
  for (const e of entries.slice(0, FEED_MAX_ENTRIES)) {
    const t = clean(text(e.title), 260).replace(/\s*\([^()]{2,80}\/[^()]{2,80}\)\s*$/, '').slice(0, 220)
    const url = linkOf(e)
    if (!t || !url) continue
    const date = text(e.pubDate ?? e.published ?? e.updated ?? e['dc:date'])
    const published = date ? new Date(date) : new Date(NaN)
    const body = text(e.description ?? e.summary ?? e.content ?? e['content:encoded'])
    const article = text(e['content:encoded']) || text(e.content) || body
    const readerText = clean(article.slice(0, 200000).replace(/<\/(?:p|div|li|h[1-6])>|<br\s*\/?>/gi, '\u001e'), 50000)
      .split('\u001e').map(line => line.trim()).filter(Boolean).join('\n\n')
    items.push({
      guid: (text(e.guid ?? e.id) || url).slice(0, 500),
      title: t,
      url,
      snippet: clean(body, 400),
      ...(readerText && (readerText.length > 400 || article !== body) ? { readerText } : {}),
      published,
    })
  }
  return { title, items }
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

// Reads a feed address and returns its posts.
export async function readFeed(feedUrl: string | null | undefined): Promise<Item[]> {
  if (!feedUrl) throw new Error('no feed address')
  const res = await get(feedUrl, 10000)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const parsed = parseFeed(await res.text())
  if (!parsed) throw new Error('not a feed')
  return parsed.items
}

// A site address becomes a Source when a feed can be found for it.
async function recogniseSite(raw: string): Promise<Source | null> {
  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    if (!url.hostname.includes('.')) return null
  } catch {
    return null
  }
  const found = await discoverFeed(url.toString())
  if (!found) return null
  const host = url.hostname.replace(/^www\./, '')
  const isHn = host === 'news.ycombinator.com' || host === 'hnrss.org'
  return {
    key: `${isHn ? 'hn' : 'rss'}:${found.feedUrl}`,
    kind: isHn ? 'hn' : 'rss',
    name: found.title || host,
    url: url.origin + (url.pathname === '/' ? '/' : url.pathname),
    feed_url: found.feedUrl,
  }
}

const TAKES = `Each entry's title, link and date, and the first 400 characters of its summary with the markup removed. At most ${FEED_MAX_ENTRIES} entries a read.`

export const feed: Connector = {
  kind: 'rss',
  name: 'Site with a feed',
  about: 'Blogs, newsletters, news sites, podcasts: anything that publishes RSS or Atom. Paste the site address and the feed is found for you.',
  takes: TAKES,
  recognise: recogniseSite,
  read: (source) => readFeed(source.feed_url),
}

// Hacker News is read through its feeds, so it shares the feed reader.
export const hackerNews: Connector = {
  kind: 'hn',
  name: 'Hacker News',
  about: 'Hacker News, through the hnrss.org feeds. The front page feed only carries posts with 100 points or more.',
  takes: TAKES,
  read: (source) => readFeed(source.feed_url),
}
