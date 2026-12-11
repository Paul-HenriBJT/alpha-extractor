// Runs the real command against a feed and a model served from this machine: no key, no outside network.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { describeModel } from '../src/models/index.ts'
import { openAiCompatibleModel } from '../src/models/openai-compatible.ts'
import { ModelSetupError } from '../src/rank.ts'

const cli = join(import.meta.dirname, '..', 'src', 'cli.ts')
const asked: { auth: string | undefined; body: any }[] = []
const seenHeaders: string[] = []
let base = ''

const feed = () => {
  const item = (n: number, hours: number) =>
    `<item><title>Post number ${n}</title><link>https://example.com/${n}</link><guid>g${n}</guid>` +
    `<pubDate>${new Date(Date.now() - hours * 3600_000).toUTCString()}</pubDate><description>Body of post ${n}</description></item>`
  return `<?xml version="1.0"?><rss version="2.0"><channel><title>Local feed</title>${[1, 2, 3].map((n) => item(n, n)).join('')}</channel></rss>`
}

const server = createServer((req, res) => {
  if (req.url === '/feed.xml') return void res.writeHead(200, { 'Content-Type': 'application/rss+xml' }).end(feed())
  if (req.url === '/api.json') {
    seenHeaders.push(String(req.headers['x-key']))
    const posts = [1, 2].map((n) => ({ id: `a${n}`, headline: `API post ${n}`, href: `https://example.com/a${n}`, when: Math.floor(Date.now() / 1000) - n * 600 }))
    return void res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ result: { posts } }))
  }
  if (req.url === '/v1/chat/completions') {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      asked.push({ auth: req.headers.authorization, body: JSON.parse(raw) })
      const content = '{"picks":[{"i":1,"score":90,"why":"It changes your plans."},{"i":0,"score":70,"why":"Worth a look."}]}'
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content } }] }))
    })
    return
  }
  if (req.url === '/denied/chat/completions') return void res.writeHead(401).end('bad key')
  if (req.url === '/broken/chat/completions') return void res.writeHead(503).end('busy')
  res.writeHead(404).end()
})

before(async () => {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => server.close())

function run(cwd: string, args: string[], env: Record<string, string> = {}) {
  return new Promise<{ code: number; out: string; err: string }>((resolve) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ANTHROPIC_|OPENAI_|EXTRACTOR_|X_BEARER)/.test(k)))
    execFile(
      process.execPath,
      ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', cli, ...args],
      { cwd, env: { ...clean, ...env } },
      (error, out, err) => resolve({ code: error ? Number(error.code ?? 1) : 0, out, err }),
    )
  })
}

test('init, add, run, keep: a Digest from a local feed and a local model', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'extractor-'))
  const model = { OPENAI_BASE_URL: `${base}/v1`, OPENAI_API_KEY: 'test-key', EXTRACTOR_MODEL: 'local-model' }

  assert.match((await run(cwd, ['run'])).err, /Start with: \.\/extract init/)

  const init = await run(cwd, ['init', '--focus', 'local posts that matter'])
  assert.equal(init.code, 0, init.err)
  assert.match(init.err, /0 sources from no pack/)

  const add = await run(cwd, ['add', `${base}/feed.xml`])
  assert.match(add.err, /Added Local feed \(rss\)\./)

  const prompt = await run(cwd, ['run', '--prompt'])
  assert.match(prompt.out, /Reader's focus: local posts that matter/)
  assert.match(prompt.out, /\[0\] \(Local feed\) Post number 1 :: Body of post 1/)
  assert.equal(asked.length, 0, 'showing the prompt must not call the model')

  const first = await run(cwd, ['run'], model)
  assert.equal(first.code, 0, first.err)
  assert.match(first.out, /2 kept from 3 posts/)
  assert.match(first.out, / 1\. Post number 2\n    Local feed\n    Why: It changes your plans\.\n    https:\/\/example\.com\/2/)
  assert.equal(asked[0].auth, 'Bearer test-key')
  assert.equal(asked[0].body.model, 'local-model')
  assert.deepEqual(asked[0].body.messages.map((m: any) => m.role), ['system', 'user'])
  assert.match(readFileSync(join(cwd, 'digest.md'), 'utf8'), /## 1\. Post number 2\n\nLocal feed\n\n\*\*Why:\*\* It changes your plans\./)

  const keep = await run(cwd, ['keep', '1'])
  assert.match(keep.err, /Keep: Post number 2/)
  const skip = await run(cwd, ['skip', '2', '9'])
  assert.match(skip.err, /Skip: Post number 1/)
  assert.match(skip.err, /no item 9/)

  // The next run does not show the same posts again, and it carries the answers.
  const again = await run(cwd, ['run', '--prompt'])
  assert.match(again.out, /They kept items like:\n- Post number 2\n/)
  assert.match(again.out, /They skipped items like:\n- Post number 1\n/)
  assert.match(again.out, /Posts \(1\):\n\[0\] \(Local feed\) Post number 3/)
})

test('explain shows what went in and what was kept or cut', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'extractor-'))
  const model = { OPENAI_BASE_URL: `${base}/v1`, EXTRACTOR_MODEL: 'local-model' }
  assert.match((await run(cwd, ['explain'])).err, /No run to explain yet/)
  await run(cwd, ['init', '--focus', 'local posts that matter'])
  await run(cwd, ['add', `${base}/feed.xml`, '@someone'])
  const ran = await run(cwd, ['run'], model)
  assert.equal(ran.code, 0, ran.err)
  assert.match(ran.err, /1 skipped \(X account\): set X_BEARER_TOKEN\./)

  const out = (await run(cwd, ['explain'])).out
  assert.match(out, /ranked by local-model at /)
  assert.match(out, /1\. Read    2 sources: 1 read, 0 read recently, 1 skipped, 0 failed\./)
  assert.match(out, /2\. Select  3 posts in the last 72 hours\. 0 already shown to you, 0 over the limit of 220 \(the oldest\)\. 3 went to the model\./)
  assert.match(out, /3\. Rank    The model kept 2 of 3\. 1 were cut\./)
  assert.match(out, /Your focus: local posts that matter/)
  assert.match(out, / 1\. \[90\] \(Local feed\) Post number 2\n        Why: It changes your plans\./)
  assert.match(out, /Cut \(1\):\n      \(Local feed\) Post number 3/)

  const record = JSON.parse(readFileSync(join(cwd, '.extractor', 'last-run.json'), 'utf8'))
  assert.match(record.prompt.user, /Posts \(3\):/)
  assert.match(record.answer, /"picks"/)
  assert.deepEqual(record.candidates.map((c: any) => [c.i, c.title, c.rank ?? null, c.score ?? null]), [
    [0, 'Post number 1', 2, 70],
    [1, 'Post number 2', 1, 90],
    [2, 'Post number 3', null, null],
  ])
})

test('a connector you wrote, and a JSON address, both feed the same run', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'extractor-'))
  await run(cwd, ['init', '--focus', 'anything local'])
  // A connector in a file of your own: it recognises "weather:<city>" and reads the local API.
  writeFileSync(
    join(cwd, 'weather.ts'),
    `export default {
      kind: 'weather',
      name: 'Weather desk',
      about: 'A made-up source for the test.',
      takes: 'The headline and the link.',
      recognise: (input: string) => input.startsWith('weather:') ? { key: input, kind: 'weather', name: 'Weather ' + input.slice(8), url: '${base}/api.json' } : null,
      read: async (source: { url: string }) => {
        const body = await (await fetch(source.url)).json()
        return body.result.posts.map((p: any) => ({ guid: p.id, title: 'Storm: ' + p.headline, url: p.href, snippet: '', published: new Date(p.when * 1000) }))
      },
    }\n`,
  )
  const file = join(cwd, 'extractor.json')
  const config = JSON.parse(readFileSync(file, 'utf8'))
  config.connectors = ['./weather.ts']
  config.sources.push({
    kind: 'json',
    key: 'json:local-api',
    name: 'Local API',
    url: 'https://example.com/api',
    feed_url: `${base}/api.json`,
    config: { items: 'result.posts', id: 'id', title: 'headline', link: 'href', date: 'when', headers: { 'X-Key': 'k-${MY_KEY}' } },
  })
  writeFileSync(file, JSON.stringify(config))

  const add = await run(cwd, ['add', 'weather:paris'])
  assert.match(add.err, /Added Weather paris \(weather\)\./)
  const list = (await run(cwd, ['connectors'])).out
  assert.match(list, /^weather: Weather desk\n  A made-up source for the test\.\n  Takes: The headline and the link\./)
  assert.match(list, /\nx: X account\n/)
  assert.match(list, /Needs: X_BEARER_TOKEN/)

  const prompt = await run(cwd, ['run', '--prompt'], { MY_KEY: 'secret' })
  assert.equal(prompt.code, 0, prompt.err)
  assert.match(prompt.out, /Posts \(4\):/)
  assert.match(prompt.out, /\(Local API\) API post 1\n/)
  assert.match(prompt.out, /\(Weather paris\) Storm: API post 2/)
  assert.ok(seenHeaders.includes('k-secret'), 'the key named in the config is sent, taken from the environment')

  // A connector file that is not a connector is refused with a clear message.
  writeFileSync(join(cwd, 'weather.ts'), 'export default { kind: 1 }\n')
  assert.match((await run(cwd, ['run', '--prompt'])).err, /must export a connector by default/)
})

test('a run with no model set up says what to do', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'extractor-'))
  await run(cwd, ['init', '--focus', 'f'])
  await run(cwd, ['add', `${base}/feed.xml`])
  const out = await run(cwd, ['run'], { OPENAI_BASE_URL: `${base}/v1` })
  assert.equal(out.code, 1)
  assert.match(out.err, /Set EXTRACTOR_MODEL/)
})

test('the OpenAI-style model tells a setup problem from a passing one', async () => {
  const ask = { system: 's', user: 'u' }
  await assert.rejects(openAiCompatibleModel({ model: 'm', baseUrl: `${base}/denied` })(ask), ModelSetupError)
  await assert.rejects(openAiCompatibleModel({ model: 'm', baseUrl: `${base}/broken` })(ask), (err: Error) => {
    assert.ok(!(err instanceof ModelSetupError))
    assert.match(err.message, /HTTP 503/)
    return true
  })
})

test('the environment decides which model ranks', () => {
  assert.deepEqual(describeModel({}), { provider: 'claude', model: null })
  assert.deepEqual(describeModel({ ANTHROPIC_API_KEY: 'k', OPENAI_API_KEY: 'k' }), { provider: 'claude', model: null })
  assert.deepEqual(describeModel({ OPENAI_BASE_URL: 'http://localhost:11434/v1', EXTRACTOR_MODEL: 'm' }), { provider: 'openai', model: 'm' })
  assert.deepEqual(describeModel({ ANTHROPIC_API_KEY: 'k', EXTRACTOR_PROVIDER: 'openai' }), { provider: 'openai', model: null })
})
