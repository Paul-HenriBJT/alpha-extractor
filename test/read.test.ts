import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkSource, clean, parseFeed } from '../src/read.ts'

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
    feed.items.map((i) => [i.title, i.url, i.guid, i.snippet, i.published.toISOString()]),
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
})
