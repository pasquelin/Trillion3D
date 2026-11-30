// Whatever the roots do — arrive one by one, leave and are compacted, change generation and come
// back, hide, move onto one another, scale past the scene, take numbers whose spellings meet (`-0`,
// `NaN`), stand in for the world DAG's cells, get a field built at run time —, the two tables of
// the placements after each image are those the text keys left (`objectTrackerHead.fixture.ts`,
// `placementsHead.fixture.ts`, the oracle): the distance fields' objects in the same order, of the
// same roots, ranks, instances, fields, assets and versions, the same records to write and regions
// named, the same atlas references; the surface atlas's placements told to the cache in the same
// order, under the same numbers, with the same roots and ranks, the same changes and versions.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { drawn, EVENTS } from './rereadEvents.fixture.ts'
import { disposePlayed, play } from './rereadPlay.fixture.ts'
import { worldOf } from './rereadWorld.fixture.ts'

afterEach(disposePlayed)

test('after each image the two tables are those the text keys left, whatever the roots do', () => {
  const done = new Set<string>()
  let held = 0
  for (const seed of [1, 2, 3, 5, 8, 13, 21, 34]) {
    const world = worldOf(seed)
    const [objects, placed] = play(world, 160, drawn).at(-1)!
    held += objects + placed
    for (const name of world.done) done.add(name)
  }
  assert.deepEqual(
    EVENTS.map(([name]) => name).filter((name) => !done.has(name)),
    [],
    'every event met',
  )
  assert.ok(held > 100, `${held} placements held at the ends`)
})
