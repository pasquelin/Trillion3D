import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  around,
  change,
  changeByTile,
  cut,
  meanChange,
  regionMask,
  shrink,
  sideBySide,
  toPixels,
} from './regions.ts'
import { grey, paint } from './parity.fixture.ts'

test('a share is cut to whole pixels inside the image; one that falls outside is empty', () => {
  assert.deepEqual(toPixels([0.25, 0.5, 0.75, 1], 8, 4), [2, 2, 6, 4])
  assert.deepEqual(toPixels([-0.5, -1, 0.3, 0.26], 10, 10), [0, 0, 3, 3])
  assert.deepEqual(toPixels([1.2, 0, 1.5, 1], 10, 10), [0, 0, 0, 0])
})

test('a mask reads the pixels inside, less those of the rectangles outside', () => {
  const mask = regionMask(4, 2, [1, 0, 4, 2], [[2, 1, 3, 2]])
  assert.deepEqual([...mask], [0, 1, 1, 1, 0, 1, 0, 1])
  assert.deepEqual([...regionMask(2, 1, null)], [1, 1])
})

test('a move is the largest channel’s, counted over 8 and over 16 levels, alpha not read', () => {
  const a = grey(4, 1, 100)
  const b = grey(4, 1, 100)
  paint(b, 0, 0, [100, 109, 100]) // 9: over 8 only
  paint(b, 1, 0, [83, 100, 100]) // 17: over both
  paint(b, 2, 0, [108, 100, 100]) // 8: neither
  b.rgba[15] = 0 // alpha of the last pixel: not read
  const all = change(a, b, regionMask(4, 1, null))
  assert.deepEqual(all, { pixels: 4, over8: 0.5, over16: 0.25, mean: (9 + 17 + 8) / 4 })
  assert.deepEqual(change(a, b, regionMask(4, 1, [2, 0, 4, 1])), {
    pixels: 2,
    over8: 0,
    over16: 0,
    mean: 4,
  })
  assert.throws(() => change(a, grey(2, 2, 0), regionMask(4, 1, null)), /BENCH_PARITY_SIZE/)
})

test('the tiles split the image four across and three down, each pixel in one, the mask read in all', () => {
  const a = grey(8, 6, 50)
  const b = paint(paint(grey(8, 6, 50), 0, 0, [90, 50, 50]), 7, 5, [90, 50, 50])
  const tiles = changeByTile(a, b, null)
  assert.equal(Object.keys(tiles).length, 13)
  assert.deepEqual([tiles.r0c0.pixels, tiles.r0c0.over16], [4, 0.25])
  assert.deepEqual([tiles.r2c3.pixels, tiles.r2c3.over16], [4, 0.25])
  assert.equal(tiles.r1c1.over8, 0)
  assert.deepEqual([tiles.all.pixels, tiles.all.over8], [48, 2 / 48])
  const read = regionMask(8, 6, null, [[0, 0, 1, 1]])
  const masked = changeByTile(a, b, read)
  assert.deepEqual([masked.r0c0.pixels, masked.r0c0.over8, masked.all.over8], [3, 0, 1 / 47])
})

test('changes are averaged by the pixels each read', () => {
  const mean = meanChange([
    { pixels: 1, over8: 1, over16: 1, mean: 30 },
    { pixels: 3, over8: 0, over16: 0, mean: 2 },
  ])
  assert.deepEqual(mean, { pixels: 4, over8: 0.25, over16: 0.25, mean: 9 })
  assert.deepEqual(meanChange([]), { pixels: 0, over8: 0, over16: 0, mean: 0 })
})

test('a shrink averages each block; the last ones take what is left', () => {
  const picture = paint(paint(grey(5, 2, 0), 1, 1, [80, 40, 0]), 4, 1, [60, 0, 0])
  const small = shrink(picture, 2)
  assert.deepEqual([small.width, small.height], [2, 1])
  assert.deepEqual([...small.rgba.subarray(0, 4)], [20, 10, 0, 255])
  assert.deepEqual([...small.rgba.subarray(4, 8)], [10, 0, 0, 255], 'the last block: 3 × 2 pixels')
})

test('a cut keeps its pixels; a crop round a share stays inside the image', () => {
  const picture = paint(grey(4, 3, 0), 2, 1, [9, 8, 7])
  const piece = cut(picture, [1, 1, 3, 3])
  assert.deepEqual([piece.width, piece.height], [2, 2])
  assert.deepEqual([...piece.rgba.subarray(4, 8)], [9, 8, 7, 255])
  assert.deepEqual(around([0.9, 0.9, 1, 1], 2, 2, picture), [2, 1, 4, 3])
  assert.deepEqual(around([0, 0, 0.1, 0.1], 10, 10, picture), [0, 0, 4, 3])
})

test('two pictures side by side keep their pixels, the gap and the shorter one’s foot black', () => {
  const both = sideBySide(grey(2, 2, 10), grey(1, 1, 200), 1)
  assert.deepEqual([both.width, both.height], [4, 2])
  assert.deepEqual([...both.rgba.subarray(0, 4)], [10, 10, 10, 255])
  assert.deepEqual([...both.rgba.subarray(8, 12)], [0, 0, 0, 255])
  assert.deepEqual([...both.rgba.subarray(12, 16)], [200, 200, 200, 255])
  assert.deepEqual([...both.rgba.subarray(28, 32)], [0, 0, 0, 255])
})
