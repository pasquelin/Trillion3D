// The room long builds share (`buildRoom.ts`) — what the coarser levels of a world's meshes are cut
// in, side by side on the page workers (`cuts.ts`): `slots()` at once, `most` of size together, one
// at once however large where none holds the room, first asked first admitted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createBuildRoom } from './buildRoom.ts'

/** A room of `slots` and `most`, and the builds it started so far, by their sizes. */
function roomOf(slots: () => number, most: number) {
  const room = createBuildRoom(slots, most)
  const started: number[] = []
  const ask = (size: number) => void room.admit(size).then(() => started.push(size))
  const settled = () => new Promise(setImmediate)
  return { room, started, ask, settled }
}

test('as many builds run at once as the room has slots, the next once one is over', async () => {
  let slots = 2
  const { room, started, ask, settled } = roomOf(() => slots, Infinity)
  for (const size of [1, 2, 3, 4]) ask(size)
  await settled()
  assert.deepEqual(started, [1, 2], 'two at once')
  room.over(1)
  await settled()
  assert.deepEqual(started, [1, 2, 3], 'the third once the first is over')
  slots = 3 // the pool reopened larger
  ask(5)
  await settled()
  assert.deepEqual(started, [1, 2, 3, 4], 'its slots read as each is admitted, first asked first')
})

test('builds hold `most` of size together, first asked first admitted, one at once however large', async () => {
  const { room, started, ask, settled } = roomOf(() => 4, 100)
  ask(60)
  ask(50)
  ask(10)
  await settled()
  assert.deepEqual(
    started,
    [60],
    'the second past the room; the third, which fits, waits behind it',
  )
  room.over(60)
  await settled()
  assert.deepEqual(started, [60, 50, 10])
  room.over(50)
  room.over(10)
  ask(500)
  await settled()
  assert.deepEqual(started, [60, 50, 10, 500], 'one past the room runs alone, never waits for ever')
  ask(1)
  await settled()
  assert.equal(started.length, 4, 'and nothing beside it')
  room.over(500)
  await settled()
  assert.deepEqual(started, [60, 50, 10, 500, 1])
})
