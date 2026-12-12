import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readAll, readContext, recognise } from '../src/connect.ts'
import type { Connector } from '../src/connect.ts'
import { parseFeed } from '../src/connectors/feed.ts'
import { clean } from '../src/connectors/http.ts'
import { BUILT_IN, checkSource } from '../src/connectors/index.ts'
import { at, mapJson } from '../src/connectors/json.ts'
import type { Item, Source } from '../src/types.ts'

const RSS = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Example &amp; Co</title>
<item><title>First &lt;b&gt;post&lt;/b&gt;</title><link>https://example.com/1</link><guid>g1</guid>
<pubDate>Thu, 10 Dec 2026 08:00:00 GMT</pubDate><description><![CDATA[<p>Hello <i>there</i>.</p>]]></description></item>
<item><title></title><link>https://example.com/2</link></item>
</channel></rss>`

const ATOM = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom site</title>
<entry><title>Entry one</title><link rel="alternate" href="https://example.org/a"/><id>tag:a</id>
<updated>2026-12-10T09:30:00Z</updated><summary>Short summary</summary></entry>
</feed>`

test('parseFeed reads RSS and skips entries with no title', () => {
  const feed = parseFeed(RSS)!
  assert.equal(feed.title, 'Example & Co')
  assert.equal(feed.items.length, 1)
  const [item] = feed.items
  assert.equal(item.title, 'First post')
  assert.equal(item.url, 'https://example.com/1')
  assert.equal(item.guid, 'g1')
  assert.equal(item.snippet, 'Hello there .')
  assert.equal(item.published.toISOString(), '2026-12-10T08:00:00.000Z')
})

test('parseFeed reads Atom', () => {
  const feed = parseFeed(ATOM)!
  assert.equal(feed.title, 'Atom site')
  assert.deepEqual(
    feed.items.map((i: Item) => [i.title, i.url, i.guid, i.snippet, i.published.toISOString()]),
    [['Entry one', 'https://example.org/a', 'tag:a', 'Short summary', '2026-12-10T09:30:00.000Z']],
  )
})

test('parseFeed says no to a page that is not a feed', () => {
  assert.equal(parseFeed('<html><body>Hi</body></html>'), null)
})

test('clean strips markup and cuts to length', () => {
  assert.equal(clean('<p>A &amp; B</p><script>x()</script>  done'), 'A & B done')
  assert.equal(clean('abcdef', 3), 'abc')
})

test('checkSource knows an X handle and a subreddit without asking the network', async () => {
  assert.deepEqual(await checkSource('@Karpathy'), {
    ok: true,
    source: { key: 'x:karpathy', kind: 'x', name: '@Karpathy', url: 'https://x.com/Karpathy' },
  })
  const x = await checkSource('https://twitter.com/paulg/')
  assert.equal(x.ok && x.source.key, 'x:paulg')
  const sub = await checkSource('r/LocalLLaMA')
  assert.deepEqual(sub.ok && [sub.source.key, sub.source.kind, sub.source.feed_url], [
    'reddit:localllama',
    'reddit',
    'https://www.reddit.com/r/LocalLLaMA/top/.rss?t=day',
  ])
  assert.deepEqual(await checkSource('   '), { ok: false, error: 'Paste an X handle, a site, a newsletter or a subreddit.' })
  assert.deepEqual(await checkSource('not an address'), { ok: false, error: 'We could not read this source. Check the address.' })
})

test('every built-in connector says what it takes', () => {
  assert.deepEqual(BUILT_IN.map((c) => c.kind), ['x', 'reddit', 'json', 'rss', 'hn'])
  for (const c of BUILT_IN) assert.ok(c.name && c.about && c.takes.length > 20, `${c.kind} must describe itself`)
})

// --- The interface, with connectors made up for the test ---------------------------

const src = (kind: string, n: number): Source => ({ key: `${kind}:${n}`, kind, name: `${kind} ${n}`, url: 'https://example.com' })
const item = (guid: string): Item => ({ guid, title: guid, url: 'https://example.com', snippet: '', published: new Date() })
const base = { name: 'n', about: 'a', takes: 't' }

test('a connector you add is asked first, and one that fails is passed over', async () => {
  const broken: Connector = { ...base, kind: 'broken', recognise: () => { throw new Error('boom') }, read: async () => [] }
  const mine: Connector = { ...base, kind: 'mine', recognise: (input) => (input.startsWith('@') ? src('mine', 1) : null), read: async () => [] }
  const out = await recognise('@karpathy', [broken, mine, ...BUILT_IN])
  assert.equal(out.ok && out.source.kind, 'mine')
})

test('readAll reads each source through its connector and reports every outcome', async () => {
  const batchCalls: string[][] = []
  const now = new Date('2026-12-11T07:00:00Z')
  const connectors: Connector[] = [
    { ...base, kind: 'plain', read: async (s) => (s.key === 'plain:2' ? Promise.reject(new Error('HTTP 500')) : [item(`${s.key}-a`)]) },
    { ...base, kind: 'keyed', needs: ['MY_TOKEN'], read: async () => [item('never')] },
    {
      ...base,
      kind: 'paid',
      metered: true,
      read: async () => [],
      readMany: async (sources, ctx) => {
        batchCalls.push(sources.map((s) => s.key))
        for (const s of sources) ctx.memory(s).seen = true
        return new Map<string, Item[] | Error>([['paid:1', [item('p1')]]])
      },
    },
  ]
  const sources = [src('plain', 1), src('plain', 2), src('keyed', 1), src('paid', 1), src('paid', 2), src('paid', 3), src('unknown', 1)]
  const memory: Record<string, Record<string, unknown>> = {}
  const seen: string[] = []
  const results = await readAll(sources, {
    connectors,
    ctx: readContext({ now, env: {}, memory: (s) => (memory[s.key] ??= {}) }),
    lastRead: (s) => (s.key === 'paid:3' ? new Date('2026-12-11T01:00:00Z') : null),
    onResult: (r) => void seen.push(r.source.key),
  })
  assert.deepEqual(
    results.map((r) => [r.source.key, r.status, r.status === 'read' ? r.items.length : r.status === 'failed' ? r.error : r.status === 'skipped' ? r.reason : '']),
    [
      ['plain:1', 'read', 1],
      ['plain:2', 'failed', 'HTTP 500'],
      ['keyed:1', 'skipped', 'set MY_TOKEN'],
      ['paid:1', 'read', 1],
      ['paid:2', 'failed', 'no result'],
      ['paid:3', 'fresh', ''],
      ['unknown:1', 'failed', 'no connector for "unknown"'],
    ],
  )
  // The paid connector was called once, for the two sources that were due.
  assert.deepEqual(batchCalls, [['paid:1', 'paid:2']])
  assert.deepEqual(memory['paid:1'], { seen: true })
  assert.equal(seen.length, sources.length)
})

test('the JSON connector maps an answer with paths', () => {
  const answer = {
    data: {
      posts: [
        { id: 7, attrs: { title: 'A <b>bold</b> claim', body: 'Text '.repeat(200) }, href: 'https://example.com/7', ts: 1797000000 },
        { id: 8, attrs: { title: '' }, href: 'https://example.com/8' },
        { id: 9, attrs: { title: 'No link, date as text' }, when: '2026-12-10T09:30:00Z' },
      ],
    },
  }
  assert.equal(at(answer, 'data.posts.0.attrs.title'), 'A <b>bold</b> claim')
  const items = mapJson(answer, { items: 'data.posts', id: 'id', title: 'attrs.title', link: 'href', text: 'attrs.body', date: 'ts' }, 'https://example.com/page')
  assert.equal(items.length, 2)
  assert.deepEqual([items[0].guid, items[0].title, items[0].url, items[0].snippet.length], ['7', 'A bold claim', 'https://example.com/7', 400])
  assert.equal(items[0].published.toISOString(), new Date(1797000000 * 1000).toISOString())
  assert.deepEqual([items[1].guid, items[1].url], ['9', 'https://example.com/page'])
  assert.throws(() => mapJson(answer, { items: 'data.nothing', title: 'x' }, 'u'), /no list at "data.nothing"/)
})

test('RSS body is readable in paragraphs but only the summary goes to ranking', () => {
  const xml = RSS.replace('</description>', '</description><content:encoded><![CDATA[<p>First paragraph.</p><p>Second.</p><script>noop()</script>]]></content:encoded>')
  const item = parseFeed(xml)!.items[0]
  assert.equal(item.snippet, 'Hello there .')
  assert.equal(item.readerText, 'First paragraph.\n\nSecond.')
})

test('X can supply the full note to the web reader without changing the ranking snippet', async (t) => {
  const { readXAccount } = await import('../src/connectors/x.ts')
  const note = 'A long post.\n\n' + 'More to read. '.repeat(80).trim()
  t.mock.method(globalThis, 'fetch', async () => Response.json({data: [
    { id: '12', text: 'Short version…', note_tweet: { text: note }, created_at: '2026-12-11T08:00:00Z' },
  ]}))
  const [item] = await readXAccount({id:'1', username:'example'}, 'test', new Date())
  assert.equal(item.readerText, note)
  assert.equal(item.snippet.length, 600)
  assert(item.title.length <= 140)
})
