// Any address that answers with JSON: most public APIs. No code to write, only a mapping.
//
// A source of this kind says where the posts are in the answer and which field is what:
//   {
//     "kind": "json", "key": "json:ask-hn", "name": "Ask HN",
//     "url": "https://news.ycombinator.com/ask",
//     "feed_url": "https://hn.algolia.com/api/v1/search_by_date?tags=ask_hn",
//     "config": { "items": "hits", "id": "objectID", "title": "title", "link": "url", "text": "story_text", "date": "created_at" }
//   }
import type { Connector } from '../connect.ts'
import type { Item, Source } from '../types.ts'
import { clean, get } from './http.ts'

// The most posts taken from one answer.
export const JSON_MAX_POSTS = 60

export type JsonMapping = {
  // Where the list of posts is in the answer, as a path: "data.children". Leave out when the answer is the list.
  items?: string
  // Paths inside one post. Only the title is required.
  title: string
  link?: string
  text?: string
  date?: string
  id?: string
  // Sent with the request. A value may name a setting, so a key stays out of this file: "Bearer ${MY_TOKEN}".
  headers?: Record<string, string>
}

// Follows a path such as "data.children.0.title" into a value.
export function at(value: unknown, path: string | undefined): unknown {
  if (!path) return value
  let cur: any = value
  for (const part of path.split('.')) {
    if (cur == null) return undefined
    cur = cur[part]
  }
  return cur
}

// A date written as text, or as seconds or milliseconds since 1970.
function toDate(v: unknown): Date {
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v)
  if (typeof v === 'string' && v.trim()) return /^\d+$/.test(v.trim()) ? toDate(Number(v)) : new Date(v)
  return new Date(NaN)
}

const str = (v: unknown) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '')

export function mapJson(answer: unknown, mapping: JsonMapping, fallbackUrl: string): Item[] {
  const list = at(answer, mapping.items)
  if (!Array.isArray(list)) throw new Error(`no list at "${mapping.items ?? ''}"`)
  const items: Item[] = []
  for (const raw of list.slice(0, JSON_MAX_POSTS)) {
    const title = clean(str(at(raw, mapping.title)), 220)
    if (!title) continue
    const url = str(at(raw, mapping.link)) || fallbackUrl
    items.push({
      guid: (str(at(raw, mapping.id)) || str(at(raw, mapping.link)) || title).slice(0, 500),
      title,
      url,
      snippet: clean(str(at(raw, mapping.text)), 400),
      published: toDate(at(raw, mapping.date)),
    })
  }
  return items
}

export async function readJson(source: Source, env: Record<string, string | undefined>): Promise<Item[]> {
  const mapping = source.config as JsonMapping | undefined
  if (!mapping || typeof mapping.title !== 'string') throw new Error('this source needs "config" with at least a "title" path')
  const headers: Record<string, string> = { Accept: 'application/json' }
  for (const [name, value] of Object.entries(mapping.headers ?? {})) {
    headers[name] = String(value).replace(/\$\{(\w+)\}/g, (_, key) => env[key] ?? '')
  }
  const res = await get(source.feed_url || source.url, 10000, headers)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return mapJson(await res.json(), mapping, source.url)
}

export const json: Connector = {
  kind: 'json',
  name: 'JSON address',
  about: 'Any address that answers with JSON, which covers most public APIs. You say where the posts are and which field is what. No code.',
  takes: `Only the fields you map: title, link, date, id, and the first 400 characters of the text. At most ${JSON_MAX_POSTS} posts a read.`,
  read: (source, ctx) => readJson(source, ctx.env),
}
