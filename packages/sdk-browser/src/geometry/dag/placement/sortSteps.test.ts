// A list sorted in steps comes out as sorted at once, whatever its length, and no step takes it whole.
import test from 'node:test'
import assert from 'node:assert/strict'
import { seeded } from '../../../session/world/loading/state.fixture.ts'
import { sortSteps } from './sortSteps.ts'

test('sorted in steps as at once, by the number or by the order asked', () => {
  const next = seeded(7)
  for (const length of [0, 1, 4095, 4096, 4097, 12_289, 40_000]) {
    const keys = Float64Array.from({ length }, () => Math.floor(next() * length)),
      sorted = keys.slice()
    let steps = 0
    for (const _ of sortSteps(sorted)) steps++
    assert.deepEqual(sorted, keys.slice().sort())
    assert.ok(steps >= length / 4096, `${steps} steps of ${length}`)
    // Ranks by a key, then by rank: equal keys keep their order.
    const ranks = Uint32Array.from(keys.keys())
    for (const _ of sortSteps(
      ranks,
      (a, b) => keys[a] > keys[b] || (keys[a] === keys[b] && a < b),
    ));
    const wanted = [...keys.keys()].sort((a, b) => keys[b] - keys[a] || a - b)
    assert.deepEqual([...ranks], wanted)
  }
})
