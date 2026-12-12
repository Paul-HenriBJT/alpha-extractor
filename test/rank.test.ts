import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildPrompt, MAX_KEPT, ModelSetupError, parsePicks, rank } from '../src/rank.ts'
import type { Candidate } from '../src/types.ts'

const candidates: Candidate[] = [
  { source: 'OpenAI News', title: 'New model released', snippet: 'It is faster and cheaper.' },
  { source: '@paulg', title: 'A short post', snippet: 'A short post' },
  { source: 'Sifted', title: 'Round closed', snippet: '' },
]

test('the prompt states the focus, the limits and every post', () => {
  const { system, user } = buildPrompt({ focus: 'AI agents', feedback: [], candidates })
  assert.match(system, /at most 10 picks/)
  assert.match(system, /scoring 50 or more/)
  assert.match(system, /under 22 words/)
  assert.ok(user.startsWith("Reader's focus: AI agents\n"))
  assert.match(user, /Posts \(3\):/)
  assert.match(user, /\[0\] \(OpenAI News\) New model released :: It is faster and cheaper\./)
  // A snippet that only repeats the title, or is empty, is left out.
  assert.match(user, /\[1\] \(@paulg\) A short post\n/)
  assert.ok(user.endsWith('[2] (Sifted) Round closed'))
  assert.doesNotMatch(user, /They kept|They skipped/)
})

test('the prompt carries what the reader kept and skipped', () => {
  const { user } = buildPrompt({
    focus: 'f',
    feedback: [
      { title: 'Good one', feedback: 'keep' },
      { title: 'Noise', feedback: 'skip' },
    ],
    candidates,
  })
  assert.match(user, /They kept items like:\n- Good one\n/)
  assert.match(user, /They skipped items like:\n- Noise\n/)
})

test('parsePicks reads plain, fenced and wrapped JSON', () => {
  const json = '{"picks":[{"i":0,"score":90,"why":"Cuts your inference bill."}]}'
  const want = [{ i: 0, score: 90, why: 'Cuts your inference bill.' }]
  assert.deepEqual(parsePicks(json, 3), want)
  assert.deepEqual(parsePicks('```json\n' + json + '\n```\n', 3), want)
  assert.deepEqual(parsePicks('Here you go:\n' + json + '\nDone.', 3), want)
})

test('parsePicks returns null for an answer that is not JSON', () => {
  assert.equal(parsePicks('I could not decide.', 3), null)
  assert.equal(parsePicks('', 3), null)
})

test('parsePicks drops bad picks, keeps each post once and never more than the limit', () => {
  const picks = [
    { i: 1, score: 140, why: 'Big if true!!' },
    { i: 1, score: 60, why: 'Same post again.' },
    { i: 7, score: 80, why: 'Points at no post.' },
    { i: 0, score: '71.6', why: '  Padded.  ' },
    { i: 2, why: 42 },
  ]
  assert.deepEqual(parsePicks(JSON.stringify({ picks }), 3), [
    { i: 1, score: 100, why: 'Big if true.' },
    { i: 0, score: 72, why: 'Padded.' },
  ])
  const many = Array.from({ length: 30 }, (_, i) => ({ i, score: 80, why: 'x' }))
  assert.equal(parsePicks(JSON.stringify({ picks: many }), 30)!.length, MAX_KEPT)
})

test('the code, not the model, holds the bar at 50 and sorts by score', () => {
  const picks = [
    { i: 0, score: 55, why: 'Third.' },
    { i: 1, score: 49, why: 'Under the bar.' },
    { i: 2, score: 91, why: 'First.' },
    { i: 3, score: 70, why: 'Second, said first.' },
    { i: 4, score: 70, why: 'Second, said after.' },
    { i: 5, why: 'No score.' },
  ]
  assert.deepEqual(
    parsePicks(JSON.stringify({ picks }), 6)!.map((p) => [p.i, p.score]),
    [
      [2, 91],
      [3, 70],
      [4, 70],
      [0, 55],
    ],
  )
  // Nothing cleared the bar: that is a valid, empty answer.
  assert.deepEqual(parsePicks('{"picks":[{"i":0,"score":10,"why":"Weak."}]}', 3), [])
  assert.deepEqual(parsePicks('{"picks":[]}', 3), [])
  // Picks with no score at all: the model ignored the format, so the answer is refused.
  assert.equal(parsePicks('{"picks":[{"i":0,"why":"a"},{"i":1,"why":"b"}]}', 3), null)
})

test('rank tries again after a bad answer and after a failed call', async () => {
  const waits: number[] = []
  let calls = 0
  const model = async () => {
    calls++
    if (calls === 1) return 'not json'
    if (calls === 2) throw new Error('network down')
    return '{"picks":[{"i":2,"score":77,"why":"Confirms the trend."}]}'
  }
  const picks = await rank(model, { focus: 'f', feedback: [], candidates }, { wait: async (ms) => void waits.push(ms) })
  assert.deepEqual(picks, [{ i: 2, score: 77, why: 'Confirms the trend.' }])
  assert.equal(calls, 3)
  assert.deepEqual(waits, [3000, 6000])
})

test('rank gives up after four tries and says why', async () => {
  let calls = 0
  const model = async () => (calls++, 'still not json')
  await assert.rejects(
    rank(model, { focus: 'f', feedback: [], candidates }, { wait: async () => {} }),
    /ranking failed: parse: still not json/,
  )
  assert.equal(calls, 4)
})

test('rank does not retry a setup problem', async () => {
  let calls = 0
  const model = async () => {
    calls++
    throw new ModelSetupError('no key')
  }
  await assert.rejects(rank(model, { focus: 'f', feedback: [], candidates }, { wait: async () => {} }), ModelSetupError)
  assert.equal(calls, 1)
})

test('a personal pick limit applies both to the prompt and the validated result', async () => {
  const posts = Array.from({ length: 60 }, () => candidates[0])
  const raw = JSON.stringify({ picks: posts.map((_, i) => ({ i, score: i + 41, why: 'Useful.' })) })
  for (const limit of [1, 6, 17, 50, 51, 2.5, 0]) {
    const expected = [51, 2.5, 0].includes(limit) ? MAX_KEPT : limit
    const list = await rank(async ({system}) => {
      assert.ok(system.includes(`at most ${expected} picks`))
      return raw
    }, { focus: '', feedback: [], candidates: posts, limit }, {attempts: 1})
    assert.equal(list.length, expected)
    assert.equal(list[0].i, 59)
    assert.ok(list.every(p => p.score >= 50))
  }
})

test('a malformed response cannot silently produce an empty edition', () => {
  for(const answer of [null,{},false,'empty',{explanation:'Incomplete'},{picks:'none'},{picks:null},{picks:[null]}, {picks:[{i:0,score:true,why:'Example'}]}, {picks:[{i:0,score:90,why:'  '}]}]){
    assert.equal(parsePicks(JSON.stringify(answer),3),null)
  }
  assert.deepEqual(parsePicks('[]',3),[])
  assert.deepEqual(parsePicks('{"picks":[]}',3),[])
})

test('recover the final complete ranking after a schema example, prose and braces inside a reason',()=>{
  const picks=[{i:1,score:89,why:'A "release" with {braces} in the title.'}]
  const answer='Expected {"picks":[]} but here is my selection.\n'+JSON.stringify({picks})+'\nDone.'
  assert.deepEqual(parsePicks(answer,3),picks)
  assert.equal(parsePicks('{"picks":[{"i":1,',3),null)
})

test('rank retries incomplete JSON objects and accepts a deliberate quiet day',async()=>{
  const answers=['{"explanation":"Incomplete."}','{"picks":[]}']
  const picks=await rank(async()=>answers.shift()!,{focus:'f',feedback:[],candidates},{wait:async()=>{}})
  assert.deepEqual(picks,[])
  assert.equal(answers.length,0)
})
