// What a ghost proof reads of a moved world against its twin or its reference (`ghostReading.ts`),
// with no GPU: a left pixel counts where a channel passes its tolerance past the images its age is
// let off, the tail under it said beside; beside a twin, two histories' residue allowed, none for a
// pass that keeps no history; the images after the stop folded, the worst by its pixels and blocks;
// at rest, a pixel counts in its region where a channel passes its tolerance, and the box holds
// them, a pixel the reading leaves out in neither; a pixel is smooth where no channel spreads past
// the levels over its 3 × 3 neighbourhood. What the tolerance lets a pixel and a block differ by is
// `tolerance.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  apartByRegion,
  excess,
  foldAfter,
  leftOver,
  smoothOf,
  type AfterFold,
} from './ghostReading.ts'
import { residueLevels, toleranceOf } from './tolerance.ts'
import { coverAges, MOVER, ROOM, WAKE } from './wake.ts'

/** Pixels, RGBA, each `[r, g, b]`. */
const image = (...pixels: [number, number, number][]) =>
  Uint8Array.from(pixels.flatMap((rgb) => [...rgb, 255]))

const GREEN = [-0.5, 1, -0.5] as const

/** A reading past `within` images of age, each channel to `levels` and no more — no store rounds
 *  the images, no dither parts them: no block is read —, on images two pixels wide. */
const heldTo = (within: number, levels: number) => ({
  within,
  tolerance: toleranceOf(levels, 0, null),
  width: 2,
})
/** A reading that read no block. */
const NO_BLOCK = { read: 0, over: 0, most: 0 }

test('the signature a pixel holds over the twin’s is its measure of the difference', () => {
  const live = image([100, 120, 100], [0, 255, 0])
  const twin = image([100, 100, 100], [90, 90, 90])
  assert.deepEqual([...excess(live, twin, GREEN)], [20, 255])
})

// Mutants: `leftOver` reading pixels covered now, red on the count of the left; the youngest age
// taken as the greater (`youngest = Math.max(youngest, age)`), red on the span; a skipped pixel
// left uncounted (`skipped++` made `void 0`), red on the skipped; the tail read where the age lets
// the pixel off (`if (age <= within) continue` dropped), red on the first.
test('a left pixel counts where a channel passes what its age allows, covered and near ones aside', () => {
  const ages = coverAges(4)
  ages.cover(Uint8Array.of(1, 0, 1, 0), 0)
  ages.cover(Uint8Array.of(0, 1, 1, 0), 1)
  ages.cover(Uint8Array.of(0, 0, 1, 0), 3)
  const live = image([100, 120, 100], [100, 101, 100], [0, 255, 0], [100, 140, 100])
  const twin = image([100, 100, 100], [100, 100, 100], [90, 90, 90], [100, 100, 100])
  const near = Uint8Array.of(0, 0, 0, 0)
  // The third pixel is covered now, the fourth never was: two left, of ages 3 and 2.
  const read = leftOver(live, twin, ages, 3, near, heldTo(2, 1))
  // The second, of age 2, let off: the tail is the first's alone.
  const blocks = NO_BLOCK
  assert.deepEqual(read, {
    left: 2,
    skipped: 0,
    differ: 1,
    most: 20,
    over: 1,
    overBy: 20,
    blocks,
    ages: [3, 3],
  })
  assert.deepEqual(
    leftOver(live, twin, ages, 3, Uint8Array.of(1, 0, 0, 0), heldTo(0, 0)),
    { left: 1, skipped: 1, differ: 1, most: 1, over: 1, overBy: 1, blocks, ages: [2, 2] },
    'the first skipped',
  )
  assert.deepEqual(
    leftOver(live, twin, ages, 3, Uint8Array.of(1, 1, 1, 1), heldTo(0, 0)),
    { left: 0, skipped: 2, differ: 0, most: 0, over: 0, overBy: 0, blocks, ages: null },
    'every one skipped: none read, two left',
  )
  assert.deepEqual(leftOver(live, twin, ages, 3, near, heldTo(0, 0)), {
    left: 2,
    skipped: 0,
    differ: 2,
    most: 20,
    over: 2,
    overBy: 20,
    blocks,
    ages: [2, 3],
  })
  assert.deepEqual(leftOver(twin, twin, ages, 3, near, heldTo(0, 0)), {
    left: 2,
    skipped: 0,
    differ: 0,
    most: 0,
    over: 0,
    overBy: 0,
    blocks,
    ages: null,
  })
})

// Mutants: the residue dropped for a pass that keeps a history (`forget > 0 ?` made `forget < 0 ?`),
// red on the levels; a tail pixel counted only where over (`if (levels > 0) differ++` made
// `if (levels > 2) differ++`), red on the tail.
test('beside a twin a pixel left differs by two histories’ residue at most, its tail said; to the bit with no history', () => {
  // Two histories under one display step each: 2 of 256 steps, 2 of 255 levels.
  assert.equal(residueLevels(10), 2)
  assert.equal(residueLevels(0), 0, 'a pass that keeps no history')
  const ages = coverAges(3)
  ages.cover(Uint8Array.of(1, 1, 1), 0)
  const live = image([102, 100, 100], [100, 101, 100], [100, 100, 103])
  const twin = image([100, 100, 100], [100, 100, 100], [100, 100, 100])
  const none = new Uint8Array(3)
  const blocks = NO_BLOCK
  assert.deepEqual(
    leftOver(live, twin, ages, 4, none, { ...heldTo(0, residueLevels(10)), width: 3 }),
    { left: 3, skipped: 0, differ: 3, most: 3, over: 1, overBy: 3, blocks, ages: [4, 4] },
    'under the residue, a tail; past it, over',
  )
  assert.deepEqual(
    leftOver(live, twin, ages, 4, none, { ...heldTo(0, residueLevels(0)), width: 3 }),
    { left: 3, skipped: 0, differ: 3, most: 3, over: 3, overBy: 3, blocks, ages: [4, 4] },
    'no history: every one over',
  )
})

// Mutants: the fold keeping the image with fewer pixels and blocks over as the worst (`>` made `<`
// in `worse`), red on it; the blocks left out of the worst (`over + here.blocks >` made `over >`),
// red on the last image.
test('the left pixels after the stop fold into the images over, their span, their ages, the worst', () => {
  const none = { over: 0 }
  let fold: AfterFold = foldAfter(null, 1, { left: 10, over: 0, blocks: none, ages: null })
  assert.equal(fold, null, 'none over, nothing folded')
  fold = foldAfter(fold, 2, { left: 10, over: 3, blocks: none, ages: [2, 4] })
  fold = foldAfter(fold, 3, { left: 10, over: 5, blocks: none, ages: [1, 3] })
  fold = foldAfter(fold, 4, { left: 10, over: 0, blocks: none, ages: null })
  fold = foldAfter(fold, 5, { left: 9, over: 1, blocks: none, ages: [6, 6] })
  assert.deepEqual(fold, {
    images: 3,
    first: 2,
    last: 5,
    ages: [1, 6],
    worst: { image: 3, left: 10, over: 5, blocks: 0 },
  })
  fold = foldAfter(fold, 6, { left: 8, over: 0, blocks: { over: 7 }, ages: [7, 8] })
  assert.deepEqual(fold?.worst, { image: 6, left: 8, over: 0, blocks: 7 }, 'its blocks the most')
})

// Mutant: `apartByRegion` counting a pixel at its tolerance (`>` made `>=` in `pixelPast`), red on
// the room.
test('at rest a pixel counts in its region past the levels allowed, the box holding them', () => {
  const twin = image([100, 100, 100], [100, 100, 100], [130, 130, 130], [90, 90, 90])
  const live = image([100, 102, 100], [100, 103, 100], [131, 130, 130], [94, 90, 90])
  const regions = Uint8Array.from([ROOM, ROOM, MOVER, WAKE])
  const none = { room: 0, wake: 0, mover: 0, rim: 0 }
  const blocks = { read: 0, over: none, most: 0 }
  assert.deepEqual(apartByRegion(live, twin, regions, 2, toleranceOf(2, 0, null)), {
    counts: { room: 1, wake: 1, mover: 0, rim: 0 },
    blocks,
    box: [1, 0, 1, 1],
  })
  assert.deepEqual(apartByRegion(twin, twin, regions, 2, toleranceOf(0, 0, null)), {
    counts: none,
    blocks,
    box: null,
  })
})

// Mutant: `apartByRegion` reading a pixel its mask leaves out, red on the room and the box.
test('a pixel the reading leaves out counts in no region and lies outside the box', () => {
  const against = image([100, 100, 100], [100, 100, 100], [100, 100, 100], [100, 100, 100])
  const live = image([110, 100, 100], [100, 100, 100], [100, 100, 100], [120, 100, 100])
  const regions = Uint8Array.from([ROOM, ROOM, ROOM, ROOM])
  const tolerance = toleranceOf(2, 0, null)
  const blocks = { read: 0, over: { room: 0, wake: 0, mover: 0, rim: 0 }, most: 0 }
  assert.deepEqual(apartByRegion(live, against, regions, 2, tolerance, Uint8Array.of(1, 1, 1, 0)), {
    counts: { room: 1, wake: 0, mover: 0, rim: 0 },
    blocks,
    box: [0, 0, 0, 0],
  })
})

// Mutant: a spread one level past the bound taken as smooth (`levels + 1`), red on the column by
// the step.
test('a pixel is smooth where no channel spreads past the levels round it, never on the border', () => {
  // 5 × 3 pixels of grey 100, the last column's green 104: a spread of 4 round the fourth column.
  const width = 5
  const pixels = Array.from({ length: 15 }, (_, p): [number, number, number] =>
    p % width === 4 ? [100, 104, 100] : [100, 100, 100],
  )
  const flat = image(...pixels)
  assert.deepEqual([...smoothOf(flat, width, 4)], [0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 0])
  assert.deepEqual([...smoothOf(flat, width, 3)], [0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0])
})
