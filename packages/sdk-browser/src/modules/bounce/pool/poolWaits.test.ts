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
  const image = (
    view: object,
    moved: boolean,
    { wanted = true, lost = false, left = false, told = true } = {},
  ) => {
    waits.viewDrawn(view, moved, false)
    if (!wanted) return
    waits.wanted()
    const flight = changes.flight()
    waits.encoded(++frame, changes.take(waits.drawn), told)
    if (left) waits.viewLeft(view)
    if (lost) flight.settled()
    else flight.submitted()
  }
  const read = (oldest: number, unfilled: number, given: number, late = 0) =>
    waits.read(frame - late, { oldest, unfilled, given })
  return { waits, image, read, asked: changes.asked, held: () => waits.kept }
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
  image(flown, false, { wanted: false })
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

// Mutants, each red: a view let go marked as moved, every probe traced again for a view that did nothing; its debt forgotten.
test('a still view let go before its statistics comes back to no image where it opened no cell, and to the cells it opened', () => {
  const { waits, image, read } = closedPool()
  const view = {}
  image(view, true)
  read(Infinity, 0, 6)
  image(view, false)
  read(Infinity, 0, 6)
  assert.equal(waits.waits(view), false, 'at rest')
  for (const given of [6, 7]) {
    image(view, false)
    waits.viewLeft(view)
    assert.equal(waits.awaited(view), false)
    assert.equal(
      waits.waits(view),
      true,
      'back before its statistics: drawn, they may tell of a cell',
    )
    read(Infinity, given - 6, given)
    assert.equal(waits.open(), false, 'none waits for it')
    assert.equal(waits.waits(view), given === 7, `${given - 6} cell opened`)
  }
  image(view, false)
  assert.equal(waits.open(), true, 'drawn again: it is awaited')
})

// Mutant: a move left with no image to settle it forgotten, red.
test('a view let go in flight is drawn again for its move when it comes back', () => {
  const { waits, image, read } = closedPool()
  const [view, other] = [{}, {}]
  image(other, false)
  read(Infinity, 0, 6)
  image(view, true)
  waits.viewLeft(view)
  assert.equal(waits.open(), false)
  for (let k = 0; k < 4; k++) {
    image(other, false)
    read(Infinity, 0, 6)
  }
  assert.equal(waits.waits(view), true)
  image(view, false)
  read(Infinity, 0, 6)
  assert.equal(waits.waits(view), false, 'its flight was settled by the images of the other')
})

// Seed 1189 of the walk, in four passes. Mutant: a lost image taken for the last whose statistics are read (`last`, which it puts back to
// none), red: the cell the pass before it opened is claimed by no view, whose own cells keep the light of the map it replaced.
test('an image lost while the statistics of those before it are in flight leaves the view the cells they opened', () => {
  const { waits, image, read } = closedPool()
  const view = {}
  image(view, false)
  read(Infinity, 0, 6)
  image(view, false)
  // The pass that opens a cell, whose neighbours owe a trace.
  image(view, false)
  image(view, false, { lost: true })
  read(Infinity, 0, 6, 2)
  image(view, false)
  read(2, 0, 7, 2)
  assert.equal(waits.waits(view), true, 'the neighbours of its cell are not traced yet')
  read(2, 0, 7)
  assert.equal(waits.open(), true)
  image(view, false)
  read(Infinity, 0, 7)
  assert.equal(waits.waits(view), false, 'traced: it holds')
})

// Mutants, each red: a move no pass took left in the waits of a view let go; one owed again since, its last image lost after it was.
test('the waits keep nothing of a view let go whose move no pass is to take', () => {
  const { waits, image, read, held } = closedPool()
  const [other, untaken, lost] = [{}, {}, {}]
  image(other, false)
  waits.viewDrawn(untaken, true, false)
  waits.wanted()
  assert.equal(held(), 1)
  waits.viewLeft(untaken)
  assert.equal(held(), 0, 'its next image enters it again')
  image(lost, true, { lost: true, left: true })
  image(other, false)
  read(Infinity, 0, 6)
  assert.equal(held(), 0)
  assert.equal(waits.waits(lost), true, 'the move is still owed')
})

// Mutant: a pass whose statistics no buffer carries waited for (`viewWaits`), red: on a busy card a still view is drawn for ever.
test('a still view asks no image for its statistics alone, and is woken by those that come late', () => {
  const { waits, image, read } = closedPool()
  const view = {}
  image(view, true)
  read(Infinity, 0, 6)
  image(view, false, { told: false })
  assert.equal(waits.waits(view), false, 'no buffer was free: nothing is owed for it')
  image(view, false, { told: false })
  assert.equal(waits.untold(3), true, 'the last pass is still to be told of')
  waits.told(3)
  assert.equal(waits.untold(3), false)
  read(1, 1, 7)
  assert.equal(waits.waits(view), true, 'the cell its untold passes opened holds nothing')
})
