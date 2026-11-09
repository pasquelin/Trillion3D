// The ranks of a record's placements: a run per placement, consecutive, a run given back taken
// again before any new rank, the last given back first, a longer one from its end.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PlacementRanks } from './placementRanks.ts'

test('each placement takes a run of new ranks past every one made, rank 0 the first model’s', () => {
  const ranks = new PlacementRanks()
  assert.deepEqual([ranks.take(1), ranks.take(1000), ranks.take(1)], [1, 2, 1002])
  assert.equal(ranks.take(0), 1003, 'a run of none holds no rank and makes none')
  assert.equal(ranks.take(1), 1003)
})

test('a run given back is taken again, the last first, a longer one from its end', () => {
  const ranks = new PlacementRanks()
  const single = ranks.take(1),
    run = ranks.take(10),
    other = ranks.take(1)
  ranks.give(run, 10)
  ranks.give(single, 1)
  assert.equal(ranks.take(1), single, 'the last given back first')
  assert.equal(ranks.take(4), run + 6, 'the end of the run that holds it')
  assert.equal(ranks.take(6), run, 'its rest, whole')
  assert.equal(ranks.take(1), other + 1, 'nothing given back left: a new rank')
  ranks.give(other, 1)
  assert.equal(ranks.take(2), other + 2, 'a run too short is passed over')
  assert.equal(ranks.take(1), other)
})
