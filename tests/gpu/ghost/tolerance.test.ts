// What a ghost proof's readings let a pixel and a block differ by (`tolerance.ts`, `blocks.ts`,
// `ghostReading.ts`), with no GPU, on synthetic images of a grey surface at level 200, the history
// stored in 11-11-10 floats (6, 6 and 5 bits): what a pixel holds alone — one step of the store a
// pixel, signs alternating — passes; what its neighbours share fails, by its blocks where each pixel
// stays under its bound (a veil), by its pixels where it is too thin or too sparse for a block mean
// (a line, an outline, the contact shadow's stamps); a step's levels are the engine's display
// bound's, by the channels of the store's format, none where under the display step the residue
// allows; a block is read where half its pixels are; a world no store rounds is held to the bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { apartByRegion, leftOver } from './ghostReading.ts'
import { blocksOf } from './blocks.ts'
import {
  blockSide,
  levelsHeld,
  residueLevels,
  storeSteps,
  toleranceOf,
  type Tolerance,
} from './tolerance.ts'
import { coverAges, ROOM } from './wake.ts'
import { mantissaBitsOf } from '../../../packages/sdk-browser/src/post/taa/colorSpaceWgsl.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'

/** The store's bits a channel (`rg11b10ufloat`), the surface's level, the histories' residue. */
const BITS = [6, 6, 5]
const LEVEL = 200
const RESIDUE = residueLevels(10)
const TOLERANCE = toleranceOf(RESIDUE, 0, BITS)
/** One step of the store a channel at the surface's level: 2, 2 and 4 levels. */
const STEP = BITS.map((bits) => storeSteps(bits)[LEVEL]!)

/** A grey image of `level`, `width` × `height`, and its pixels' writers: `add(x, y, rgb)` moves the
 *  pixel at column `x`, row `y` by `rgb` levels, `addOver(x0, y0, x1, y1, rgb)` each of the
 *  rectangle from (`x0`, `y0`) to before (`x1`, `y1`). */
function surface(width: number, height: number, level = LEVEL) {
  const image = new Uint8Array(4 * width * height).fill(level)
  const add = (x: number, y: number, rgb: readonly number[]) => {
    for (let c = 0; c < 3; c++) image[4 * (y * width + x) + c]! += rgb[c]!
  }
  const addOver = (x0: number, y0: number, x1: number, y1: number, rgb: readonly number[]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) add(x, y, rgb)
  }
  return { image, add, addOver, width, height }
}

/** One store step on every channel of every pixel of `of`, its sign alternating pixel by pixel. */
function storeNoise(of: ReturnType<typeof surface>) {
  for (let y = 0; y < of.height; y++)
    for (let x = 0; x < of.width; x++) {
      const sign = (x + y) % 2 ? 1 : -1
      of.add(x, y, [sign * STEP[0]!, sign * STEP[1]!, sign * STEP[2]!])
    }
}

/** `live` read against a still surface as the pixels a mover left five images before, every one,
 *  and at rest in one region: the left reading's pixels and blocks over, the region's. */
function read(live: ReturnType<typeof surface>, tolerance: Tolerance = TOLERANCE) {
  const { width, height, image } = live
  const against = surface(width, height).image
  const ages = coverAges(width * height)
  ages.cover(new Uint8Array(width * height).fill(1), 0)
  const held = { within: 0, tolerance, width }
  const left = leftOver(image, against, ages, 5, new Uint8Array(width * height), held)
  const regions = new Uint8Array(width * height).fill(ROOM)
  const apart = apartByRegion(image, against, regions, width, tolerance)
  return { left, apart }
}

test('a history holding nothing allows no level; one holding a share, that share of the range', () => {
  assert.equal(levelsHeld(0), 0)
  assert.equal(levelsHeld(1 / 256), 1)
  assert.equal(levelsHeld(2 / 256), 2)
  assert.equal(levelsHeld(0.5), 128)
})

// Mutants: the store's step doubled (`Math.ceil(moved)` made `2 * Math.ceil(moved)`), red on the
// levels; a step under the residue's display step counted (`moved > RESIDUE_STEP ?` made
// `moved > 0 ?`), red on the dark level and on half floats.
test('one step of the store moves a level by the display bound’s levels, at most 3.2 in 5 bits, none under a display step', () => {
  assert.deepEqual(STEP, [2, 2, 4])
  assert.equal(maxOf(storeSteps(5)), 4, 'a 5-bit step at the display’s steepest')
  assert.equal(maxOf(storeSteps(6)), 2)
  assert.deepEqual([storeSteps(5)[17], storeSteps(5)[18]], [0, 2], 'past a display step from 18')
  assert.equal(maxOf(storeSteps(10)), 0, 'a half float’s step, a tenth of a level at most')
})

// Mutant: every channel given the blue's step (`steps?.[c]!` made `steps?.[2]!` in `toleranceOf`),
// red on the 11-11-10 floats' red and green.
test('the store’s term follows its format: the 11-11-10 floats’ blue wider than red and green, half floats none past the residue', () => {
  const packed = toleranceOf(RESIDUE, 0, mantissaBitsOf('rg11b10ufloat')).pixel
  assert.deepEqual([packed[0]![LEVEL], packed[1]![LEVEL], packed[2]![LEVEL]], [4, 4, 6])
  const half = toleranceOf(RESIDUE, 0, mantissaBitsOf('rgba16float'))
  for (const channel of half.pixel) assert.ok(channel.every((levels) => levels === RESIDUE))
  assert.equal(half.block.side, 0, 'each pixel held to the residue: no block')
  const five = surface(32, 32)
  five.add(16, 16, [5, 5, 5])
  assert.equal(read(five, half).left.over, 1, 'a pixel five levels off refused')
})

test('a block is read to the residue on a side that holds what is own to its pixels to a quarter of it', () => {
  assert.equal(blockSide(4, 0, 2), 13, 'a 5-bit store, beside a twin')
  assert.equal(blockSide(4, 2, 2), 13, 'and the dither, against a reference')
  assert.equal(blockSide(0, 2, 2), 7, 'the dither alone')
  assert.equal(blockSide(0, 0, 2), 0, 'nothing own to the pixels: no block')
  assert.deepEqual(TOLERANCE.block, { levels: 2, side: 13 })
  assert.deepEqual(toleranceOf(0, 2, null).block, { levels: 1, side: 13 }, 'no history: a step')
})

test('zero-mean noise of one store step on every pixel passes, pixels and blocks', () => {
  const live = surface(48, 40)
  storeNoise(live)
  const { left, apart } = read(live)
  assert.equal(left.over, 0)
  assert.equal(left.blocks.over, 0)
  assert.ok(left.blocks.read > 0, 'blocks read')
  assert.ok(left.blocks.most < 0.1, `a mean of ${left.blocks.most}`)
  assert.deepEqual([apart.counts.room, apart.blocks.over.room], [0, 0])
})

// Mutant: the block reading removed (`if (block.side === 0) return found` made `return found`), red
// on the veil and the blob.
test('the same noise and a veil of the residue and one level over a block fails by its blocks', () => {
  const live = surface(48, 40)
  storeNoise(live)
  const veil = RESIDUE + 1
  live.addOver(10, 10, 30, 30, [veil, veil, veil])
  const { left, apart } = read(live)
  assert.ok(left.blocks.over > 0, 'the veil’s blocks')
  assert.ok(apart.blocks.over.room > 0, 'at rest too')
  assert.ok(left.blocks.most > RESIDUE, `a mean of ${left.blocks.most}`)
})

test('a veil under each pixel’s bound is caught by its blocks alone', () => {
  const live = surface(48, 40)
  live.addOver(10, 10, 30, 30, [3, 3, 3])
  const { left } = read(live)
  assert.equal(left.over, 0, 'no pixel past its bound')
  assert.ok(left.blocks.over > 0, 'its blocks past the residue')
})

test('a blob of 8 × 8 block means of 11 levels over 6 × 5 such blocks fails by its blocks', () => {
  const live = surface(80, 64)
  live.addOver(16, 12, 64, 52, [11, 11, 11])
  assert.ok(read(live).left.blocks.over > 0)
})

// Mutant: a pixel past its channel's bound let through (`> pixel[c]` made `> pixel[c] + 99`), red
// on the line, the outline and the stamps.
test('a line one pixel wide past the store’s step fails by its pixels, too thin for a block', () => {
  const live = surface(48, 40)
  storeNoise(live)
  // Past its bound by a level where its own step takes one back.
  const past = TOLERANCE.pixel[0]![LEVEL]! + STEP[0]! + 1
  for (let y = 5; y < 35; y++) live.add(24, y, [past, 0, 0])
  const { left } = read(live)
  assert.equal(left.over, 30, 'every pixel of the line')
  assert.equal(left.blocks.over, 0, 'a line’s mean over a block is under the residue')
})

test('an outline one or two pixels wide, 8 to 40 levels, fails by its pixels', () => {
  const live = surface(64, 48)
  for (let x = 10; x < 54; x++) {
    const levels = 8 + ((x * 7) % 33)
    live.add(x, 10, [levels, levels, levels])
    live.add(x, 11, [levels, levels, levels])
    live.add(x, 37, [levels, levels, levels])
  }
  assert.ok(read(live).left.over >= 88)
})

test('the contact shadow’s two stamps behind the block, 3 to 13 levels darker, fail by their pixels alone', () => {
  const mat = surface(320, 180, 230)
  const live = surface(320, 180, 230)
  // About 28 pixels: every other one of a 12 × 4 box, and of a 2 × 4 one 43 columns on.
  const stamp = (x0: number, x1: number) => {
    for (let y = 96; y <= 99; y++)
      for (let x = x0; x <= x1; x++)
        if ((x + y) % 2 === 0) live.add(x, y, Array(3).fill(-(3 + ((x * 3 + y) % 11))))
  }
  stamp(210, 221)
  stamp(264, 265)
  const ages = coverAges(320 * 180)
  ages.cover(new Uint8Array(320 * 180).fill(1), 0)
  const held = { within: 0, tolerance: TOLERANCE, width: 320 }
  const left = leftOver(live.image, mat.image, ages, 20, new Uint8Array(320 * 180), held)
  assert.ok(left.over > 0, 'the stamps’ darkest pixels')
  assert.equal(left.blocks.over, 0, 'too small and sparse for a block mean')
})

test('a single pixel one step off passes; two steps off in the coarsest channel fails, past the residue and a step', () => {
  const one = surface(32, 32)
  one.add(16, 16, [0, 0, STEP[2]!])
  assert.equal(read(one).left.over, 0)
  const two = surface(32, 32)
  two.add(16, 16, [0, 0, 2 * STEP[2]!])
  // Two steps of 4 levels pass the residue of 2 and a step: as (a) states, where a step passes the
  // residue.
  assert.ok(2 * STEP[2]! > RESIDUE + STEP[2]!)
  assert.equal(read(two).left.over, 1)
})

test('a world no store rounds, its pass keeping no history, is held to the bit', () => {
  const exact = toleranceOf(residueLevels(0), 0, null)
  const live = surface(32, 32)
  live.add(3, 4, [0, 1, 0])
  const { left } = read(live, exact)
  assert.equal(left.over, 1, 'one level off')
  assert.deepEqual(left.blocks, { read: 0, over: 0, most: 0 }, 'no block read: the pixels hold it')
})

// Mutant: a block read whatever its pixels read (`sums[3]! >= least` made `sums[3]! > 0`), red on
// the block under half read.
test('a block with fewer than half its pixels read is not read, and a reading with none read says so', () => {
  const side = 13
  const half = new Uint8Array(side * side)
  const image = new Uint8Array(4 * side * side).fill(LEVEL)
  const block = { levels: 2, side }
  // 85 of the 169: the middle column's blocks, rows 0 to 6, hold every one.
  half.fill(1, 0, 85)
  assert.equal(blocksOf(image, image, half, side, block).read, 7)
  half[84] = 0
  assert.deepEqual(blocksOf(image, image, half, side, block), { read: 0, over: 0, most: 0 })
})
