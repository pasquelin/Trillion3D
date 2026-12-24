// A still view beside one in flight (`poolWaits.ts`), on statistics written by hand: what the random walk (`poolWalk.test.ts`) meets too rarely.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPoolChanges } from './poolChanges.ts'
import { createPoolWaits } from './poolWaits.ts'

/** The waits of a pool whose first pass is over, and an image of a view in it. */
function closedPool() {
  const changes = createPoolChanges()
  const waits = createPoolWaits(changes.asked)
  let frame = 0
  const image = (view: object, moved: boolean, wanted = true) => {
    waits.viewDrawn(view, moved, false)
    if (!wanted) return
    waits.wanted()
    changes.flight()
    waits.encoded(++frame, changes.take(waits.drawn), true)
  }
  const read = (oldest: number, unfilled: number, given: number) =>
    waits.read(frame, { oldest, unfilled, given })
  return { waits, image, read, asked: changes.asked }
}

// Mutant: a view that no longer wants the pool counted as moving in it (`flownBeside`), red: the still one holds on for ever.
test('the cells a still view opened beside a flight wake it once the flight is over, or wants the pool no more', () => {
  const { waits, image, read } = closedPool()
  const still = {},
    flown = {}
  image(still, true)
  read(Infinity, 0, 6)
  assert.equal(waits.waits(still), false, 'settled')
  image(flown, true)
  read(1, 0, 6)
  image(still, false)
  read(1, 1, 7)
  assert.equal(waits.waits(still), true, 'the cell it opened holds nothing')
  image(flown, true)
  read(1, 0, 7)
  assert.equal(waits.waits(still), false, 'filled: it holds while the other flies')
  image(flown, false, false)
  assert.equal(waits.waits(flown), false, 'a pool its image does not want keeps no view awake')
  assert.equal(waits.waits(still), true, 'the maps beside its cell are filtered again')
  image(still, false)
  read(Infinity, 0, 7)
  assert.equal(waits.waits(still), false)
})

// Mutant: a forced full update waited for as a change of the light (`encoded`), red: each image asks the next, for ever.
test('a full update a setting forces at every image is no change of the light: the view holds on the last one asked', () => {
  const { waits, image, read, asked } = closedPool()
  const view = {}
  const forced = (k: number) => {
    asked.discard = asked.forced = true
    image(view, k === 1)
    // Every probe given back and traced once, by this image: each still owes its second round.
    read(k, 0, 6 * k)
  }
  asked.restart = true
  forced(1)
  assert.equal(waits.waits(view), true, 'the lights changed, and the maps are filtered once')
  forced(2)
  assert.deepEqual([waits.waits(view), waits.open()], [false, false])
  forced(3)
  assert.deepEqual([waits.waits(view), waits.open()], [false, false])
})
