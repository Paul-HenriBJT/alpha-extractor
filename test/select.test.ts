import assert from 'node:assert/strict'
import { test } from 'node:test'
import { extract } from '../src/extract.ts'
import { MAX_CANDIDATES, selectCandidates } from '../src/select.ts'

const now = new Date('2026-12-11T07:00:00Z')
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3600_000)
const post = (id: number, h: number) => ({ id, title: `Post ${id}`, snippet: '', source: 'Feed', published: hoursAgo(h) })

test('a normal day: the last 24 hours, newest first, without what was shown before', () => {
  const posts = Array.from({ length: 20 }, (_, i) => post(i, i + 1)).concat(post(99, 30))
  const picked = selectCandidates(posts, { now, shown: (p) => p.id === 0 })
  assert.equal(picked.length, 19)
  assert.equal(picked[0].id, 1)
  assert.ok(picked.every((p) => p.id !== 0 && p.id !== 99))
})

test('a thin day looks back 72 hours', () => {
  const posts = [post(1, 2), post(2, 30), post(3, 71), post(4, 80)]
  assert.deepEqual(selectCandidates(posts, { now }).map((p) => p.id), [1, 2, 3])
})

test('never more than the limit, and the newest win', () => {
  const posts = Array.from({ length: 300 }, (_, i) => post(i, 1 + i / 100))
  const picked = selectCandidates(posts, { now })
  assert.equal(picked.length, MAX_CANDIDATES)
  assert.equal(picked[0].id, 0)
  assert.equal(picked.at(-1)!.id, MAX_CANDIDATES - 1)
})

test('extract maps the model picks back to the posts', async () => {
  const posts = Array.from({ length: 16 }, (_, i) => post(i, i + 1))
  const seen: string[] = []
  const model = async (req: { system: string; user: string }) => {
    seen.push(req.user)
    return '{"picks":[{"i":3,"score":88,"why":"First."},{"i":0,"score":61,"why":"Second."}]}'
  }
  const out = await extract({ model, focus: 'robots', feedback: [], posts, now })
  assert.equal(out.candidates.length, 16)
  assert.deepEqual(
    out.alphas.map((a) => [a.rank, a.post.id, a.score, a.why]),
    [
      [1, 3, 88, 'First.'],
      [2, 0, 61, 'Second.'],
    ],
  )
  assert.match(seen[0], /Reader's focus: robots/)
})

test('extract does not call the model when there is nothing new', async () => {
  let calls = 0
  const out = await extract({ model: async () => (calls++, '{}'), focus: 'f', feedback: [], posts: [], now })
  assert.deepEqual(out, { candidates: [], alphas: [] })
  assert.equal(calls, 0)
})
