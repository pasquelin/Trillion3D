import test from 'node:test'
import assert from 'node:assert/strict'
import { check, frame, keysOf, queueOf, rec, scene, world } from './sets.fixture.ts'
import { renumberingOf } from '../../placement/ranks/rankMap.ts'
import { lcgRandom } from '../../../../math/src/sequence/random.ts'

test('the incremental sets answer what the whole-set version answered, image after image', () => {
  const world = scene()
  // A camera that moves: the cut grows, slides, shrinks, empties and comes back — and it names
  // transparent clusters (16 to 19) exactly as it names opaque ones.
  const cuts: number[][] = [
    [0, 1, 2, 3, 16],
    [0, 1, 2, 3, 16],
    [2, 3, 4, 5, 6, 16, 17],
    [6, 7, 8, 9, 10, 11, 18],
    [],
    [1, 3, 5, 7, 9, 11, 13, 15, 16, 17, 18, 19],
    [0, 2, 4, 19],
  ]
  cuts.forEach((ids, index) => check(world, ids, `image ${index}`))
})

test('the CPU cut goes through the same delta, and the GPU resumes against it', () => {
  const world = scene()
  const { tracking, delta, packed } = world
  const { holders } = world.bootstrapKey
  frame(world, [0, 1, 2, 3, 16])
  // It names its records and not ranks; the delta draws the same ranks from them, and the sets move
  // by what moved — neither emptied nor rebuilt.
  delta.adoptRecords([packed[10], packed[11], packed[19]], (rec) => packed.indexOf(rec))
  world.cut()
  world.stream()
  assert.deepEqual(
    keysOf(tracking.wanted),
    new Set([packed[10], packed[11], packed[19]].map(tracking.keyOf).filter((k) => !holders[k])),
  )
  assert.equal(delta.exitedCount, 5, 'the five pages of the previous cut have left')
  // The GPU takes the image back: its delta starts from what the CPU left, not from zero.
  check(world, [0, 1, 16], 'retour coupe GPU')
})

test('an image that moves no page touches no set at all', () => {
  const world = scene()
  const { delta, sets, tracking } = world
  const ids = [0, 1, 2, 3, 4, 5, 16, 17, 18, 19]
  frame(world, ids)
  const wantedBefore = queueOf(tracking.wanted)
  const listBefore = tracking.wanted.list
  // The pin step drains these; nothing else may add to them once the cut stops moving.
  const entering = sets.coverEntering.count,
    leaving = sets.coverLeaving.count
  for (let image = 0; image < 100; image++) {
    frame(world, ids)
    assert.equal(delta.enteredCount, 0)
    assert.equal(delta.exitedCount, 0)
  }
  assert.equal(sets.coverEntering.count, entering)
  assert.equal(sets.coverLeaving.count, leaving)
  // Same backing array, same members, in the same places: nothing was rebuilt or reallocated.
  assert.equal(tracking.wanted.list, listBefore)
  assert.deepEqual(queueOf(tracking.wanted), wantedBefore)
})

test('the pin step hears of the root cover alone: its pages at open, then each holder that moves it', () => {
  const world = scene()
  const { sets, tracking, packed } = world
  const { holders } = world.bootstrapKey
  const covered = [...keysOf(sets.coverEntering)]
  assert.deepEqual(
    new Set(covered),
    new Set(Array.from({ length: tracking.keyCount }, (_, k) => k).filter((k) => holders[k])),
    'the cover at open',
  )
  sets.coverEntering.clear()
  // A cut that moves the queue, past the budget or not, tells the pins nothing.
  frame(world, [2, 4, 6, 8, 10, 12, 14], 3)
  frame(world, [2, 4, 6, 8, 10, 12], 3)
  assert.equal(sets.coverEntering.count + sets.coverLeaving.count, 0)
  // A cell's holder brings a page into the cover, then takes it away.
  const page = packed[14]
  sets.holdCover([page], true)
  assert.deepEqual([...keysOf(sets.coverEntering)], [tracking.keyOf(page)])
  sets.holdCover([page], false)
  assert.deepEqual(
    [sets.coverEntering.count, [...keysOf(sets.coverLeaving)]],
    [0, [tracking.keyOf(page)]],
  )
})

test('past the budget, the wanted packed pages follow the wanted records through takes and drops in any order', () => {
  const world = scene()
  const { sets, tracking, packed, bootstrapKey } = world
  const next = lcgRandom(1580),
    draw = (n: number) => Math.floor(next() * n)
  let most = 0
  for (let step = 0; step < 400; step++) {
    const op = next(),
      wanted = tracking.wanted
    if (op < 0.1) {
      // A cut over a pool of fewer slots than it asks: the pool takes some, the cut drops others.
      const cut = packed.map((_, id) => id).filter(() => next() < 0.5)
      frame(world, cut, 1 + draw(8))
    } else if (op < 0.85) {
      const page = packed[draw(packed.length)]
      if (!bootstrapKey.holders[tracking.keyOf(page)]) sets.take(tracking.keyOf(page), page)
    } else if (wanted.count) sets.drop(wanted.list[draw(wanted.count)])
    const mirror = sets.wantedPacked
    assert.equal(mirror.count, wanted.count, `step ${step}: count`)
    const want = tracking.wantedPages.map((page) => packed.indexOf(page))
    assert.deepEqual([...mirror.ints.view.subarray(0, mirror.count)], want, `step ${step}`)
    most = Math.max(most, wanted.count)
  }
  // The mirror grew past its first room (8) while it held entries.
  assert.ok(most > 8, `${most} wanted at most`)
})

test('a take refused leaves the wanted records and their packed pages as they were', () => {
  const { sets, tracking, packed } = scene()
  sets.take(tracking.keyOf(packed[2]), packed[2])
  assert.throws(() => sets.take(tracking.keyOf(packed[4])), /RESIDENCY_WANTED_UNPLACED/)
  sets.take(tracking.keyOf(packed[6]), packed[6])
  const mirror = sets.wantedPacked
  assert.deepEqual(
    [
      tracking.wantedPages.map((page) => packed.indexOf(page)),
      [...mirror.ints.view.subarray(0, mirror.count)],
    ],
    [
      [2, 6],
      [2, 6],
    ],
  )
})

test('a compaction of the ranks has the wanted list name each page at its new packed rank, one let go dropped', () => {
  const held = world(['a', 'b', 'c', 'd'].map((url) => rec(url, 0)))
  const { sets, tracking, packed } = held
  frame(held, [0, 1, 2, 3])
  const words = () => Array.from(sets.wantedPacked.ints.view.subarray(0, sets.wantedPacked.count))
  assert.deepEqual(
    words(),
    tracking.wantedPages.map((page) => packed.indexOf(page)),
  )
  // The second page's root let go: the pages after it take the ranks before theirs.
  sets.renumber(renumberingOf(4, (old) => old !== 1))
  const stays = [packed[0], packed[2], packed[3]]
  assert.deepEqual(
    words(),
    tracking.wantedPages.map((page) => stays.indexOf(page)),
  )
  assert.deepEqual(
    keysOf(tracking.wanted),
    new Set(stays.map(tracking.keyOf)),
    'the one let go dropped',
  )
})
