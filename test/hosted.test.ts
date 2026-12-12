import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rankHosted, RETRY_BATCH } from '../src/hosted.ts'
import { RANK_ATTEMPTS } from '../src/rank.ts'

const candidates = Array.from({ length: 160 }, (_, i) => ({
  title: 'Item ' + i,
  source: 'Source ' + Math.floor(i / 2),
  snippet: '',
}))
const input = { candidates, focus: 'software', feedback: [] }
const wait = async () => {}

test('hosted recovery tries a smaller prompt and retains original indices', async () => {
  let calls = 0
  const picks = await rankHosted(
    async ({ user }) => {
      calls++
      if (calls <= RANK_ATTEMPTS) return 'invalid'
      assert(user.includes('Posts (' + RETRY_BATCH + ')'))
      return '{"picks":[{"i":5,"score":71,"why":"New release."}]}'
    },
    input,
    { wait },
  )
  assert.equal(calls, RANK_ATTEMPTS + 1)
  assert.equal(picks[0].i, 5)
  assert.equal(picks[0].score, 71)
})

test('the hosted feed labels unranked posts and respects the daily limit and source diversity', async () => {
  const offline = async () => {
    throw new Error('Offline')
  }
  const picks = await rankHosted(offline, { ...input, limit: 2 }, { wait })
  assert.deepEqual(
    picks.map((p) => p.i),
    [0, 2],
  )
  assert.ok(picks.every((p) => p.why.includes('ranking was unavailable')))
  assert.equal((await rankHosted(offline, input, { wait })).length, 5)
  assert.deepEqual(await rankHosted(async () => '{"picks":[]}', input, { wait }), [])
})
