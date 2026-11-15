// What a ghost proof reads of a moved world against its twin (`ghostReading.ts`), with no GPU: a
// left pixel counts where a channel passes what its age allows; at rest, a pixel counts in its
// region where a channel passes the levels allowed, and the box holds them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { apartByRegion, excess, leftOver, levelsHeld } from './ghostReading.ts'
import { coverAges, MOVER, ROOM, WAKE } from './wake.ts'

/** Pixels, RGBA, each `[r, g, b]`. */
const image = (...pixels: [number, number, number][]) =>
  Uint8Array.from(pixels.flatMap((rgb) => [...rgb, 255]))

const GREEN = [-0.5, 1, -0.5] as const

test('a history holding nothing allows no level; one holding a share, that share of the range', () => {
  assert.equal(levelsHeld(0), 0)
  assert.equal(levelsHeld(1 / 256), 1)
  assert.equal(levelsHeld(2 / 256), 2)
  assert.equal(levelsHeld(0.5), 128)
})

test('the signature a pixel holds over the twin’s is its measure of the difference', () => {
  const live = image([100, 120, 100], [0, 255, 0])
  const twin = image([100, 100, 100], [90, 90, 90])
  assert.deepEqual([...excess(live, twin, GREEN)], [20, 255])
})

// Mutant: `leftOver` reading pixels covered now, red on the count of the left.
test('a left pixel counts where a channel passes what its age allows, covered and near ones aside', () => {
  const ages = coverAges(4)
  ages.cover(Uint8Array.of(1, 1, 1, 0), 0)
  ages.cover(Uint8Array.of(0, 0, 1, 0), 3)
  const live = image([100, 120, 100], [100, 101, 100], [0, 255, 0], [100, 140, 100])
  const twin = image([100, 100, 100], [100, 100, 100], [90, 90, 90], [100, 100, 100])
  const near = Uint8Array.of(0, 0, 0, 0)
  // The third pixel is covered now, the fourth never was: two left, the first past its bound.
  const read = leftOver(live, twin, ages, 3, near, (age) => (age === 3 ? 1 : Infinity))
  assert.deepEqual(read, { left: 2, over: { 3: 1 } })
  assert.deepEqual(
    leftOver(live, twin, ages, 3, Uint8Array.of(1, 0, 0, 0), () => 0),
    {
      left: 1,
      over: { 3: 1 },
    },
  )
})

// Mutant: `apartByRegion` counting a pixel at the allowed levels, red on the room.
test('at rest a pixel counts in its region past the levels allowed, the box holding them', () => {
  const twin = image([100, 100, 100], [100, 100, 100], [130, 130, 130], [90, 90, 90])
  const live = image([100, 102, 100], [100, 103, 100], [131, 130, 130], [94, 90, 90])
  const regions = Uint8Array.from([ROOM, ROOM, MOVER, WAKE])
  assert.deepEqual(apartByRegion(live, twin, regions, 2, 2), {
    counts: { room: 1, wake: 1, mover: 0, rim: 0 },
    box: [1, 0, 1, 1],
  })
  assert.deepEqual(apartByRegion(twin, twin, regions, 2, 0), {
    counts: { room: 0, wake: 0, mover: 0, rim: 0 },
    box: null,
  })
})
