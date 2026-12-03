// A cache of what was asked last (`askedLast`): past its bound, the one asked longest ago goes,
// handed over; a key asked again is the newest.
import test from 'node:test'
import assert from 'node:assert/strict'
import { askedLast } from './askedLast.ts'

test('past its bound, the one asked longest ago goes, a key asked again the newest', () => {
  const kept = new Map<string, number>()
  const gone: [string, number][] = []
  const ask = (key: string, value: number) =>
    askedLast(kept, key, value, 2, (k, v) => void gone.push([k, v]))
  assert.equal(ask('a', 1), 1)
  ask('b', 2)
  ask('a', 3)
  ask('c', 4)
  assert.deepEqual(gone, [['b', 2]], 'b asked longest ago, a asked again')
  assert.deepEqual(
    [...kept],
    [
      ['a', 3],
      ['c', 4],
    ],
  )
})
