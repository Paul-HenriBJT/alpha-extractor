import assert from 'node:assert/strict'
import { test } from 'node:test'
import {fitReadingTime,highlightIndices,readingSeconds} from '../src/reading.ts'

test('two shorter cards can beat a higher scoring long card',()=>{
  const picks=[
    {title:'Long',why:'detail '.repeat(17),score:98},
    {title:'Short',why:'detail '.repeat(7),score:81},
    {title:'Quick',why:'detail '.repeat(7),score:72}
  ]
  assert.deepEqual(picks.map(readingSeconds),[6,3,3])
  assert.deepEqual(fitReadingTime(picks,6),{indices:[1,2],seconds:6})
  assert.deepEqual(highlightIndices(picks),[1,2])
  assert.deepEqual(highlightIndices([]),[])
})
