import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cellMetrics, consecutivePairs, settleFrames } from './metrics.ts'
import { block, cellOf, grey, paint } from './parity.fixture.ts'

test('the pairs of a window are its consecutive images both captured', () => {
  assert.deepEqual(consecutivePairs([[2, 6]], new Set([2, 3, 4, 6])), [
    [2, 3],
    [3, 4],
  ])
  assert.deepEqual(consecutivePairs(undefined, new Set([1, 2])), [])
})

test('an image settles where its moves stay at the floor, a quarter and a tenth of a percent over it', () => {
  const curve: [number, number][] = [
    [11, 0.5],
    [12, 0.02],
    [13, 0.004],
    [14, 0.003],
    [15, 0.003],
  ]
  assert.equal(settleFrames(curve, 0.003, 10), 3)
  assert.equal(
    settleFrames(
      [
        [11, 0.001],
        [12, 0.5],
      ],
      0.001,
      10,
    ),
    null,
    'it moves again: not settled',
  )
  assert.equal(settleFrames([], 0, 10), null)
})

test('a still window’s noise leaves out the moving objects’ boxes of both images, each image read once', () => {
  const pictures = new Map([
    [10, grey(8, 6, 50)],
    [11, paint(block(grey(8, 6, 50), [4, 3, 8, 6], [200, 200, 200]), 0, 0, [70, 50, 50])],
    [12, block(grey(8, 6, 50), [4, 3, 8, 6], [200, 200, 200])],
  ])
  const box = [0.5, 0.5, 1, 1, 'driving car 3'] as const
  const cell = cellOf({ windows: { still: [[10, 12]] }, objects: { 11: [box], 12: [box] } })
  const loads: number[] = []
  const metrics = cellMetrics(
    cell,
    [10, 11, 12],
    (frame) => (loads.push(frame), pictures.get(frame)!),
  )
  assert.deepEqual(loads, [10, 11, 12])
  const all = metrics.still!.tiles.all
  assert.deepEqual(
    [metrics.still!.pairs, all.pixels, all.over8, all.over16],
    [2, 72, 2 / 72, 2 / 72],
  )
  assert.equal(all.mean, 40 / 72)
  assert.equal(metrics.still!.tiles.r0c0.over8, 2 / 8, 'the pixel that moved, in its tile')
  assert.equal(metrics.moving, null)
  assert.equal(metrics.trail, null)
})

test('the trail is read where the focus stood four images before and stands no more, against eight images later', () => {
  // A block 100 px wide moving 20 px an image along a strip 1000 × 20: at image 4 its trail behind it
  // (x 0 to 70, out of its grown boxes at images 4 and 12) is 40 levels over the clean image 12.
  const boxes = Array.from({ length: 30 }, (_, f) => [f / 50, 0, f / 50 + 0.1, 1] as const)
  const at4 = block(
    block(grey(1000, 20, 50), [0, 0, 70, 20], [90, 90, 90]),
    [80, 0, 180, 20],
    [200, 0, 0],
  )
  const at12 = block(grey(1000, 20, 50), [240, 0, 340, 20], [200, 0, 0])
  const cell = cellOf({ trail: true, focusBoxes: boxes })
  const pictures = new Map([
    [4, at4],
    [12, at12],
  ])
  const metrics = cellMetrics(cell, [4, 12], (frame) => pictures.get(frame)!)
  assert.deepEqual(metrics.trail!.pairs, 1)
  assert.deepEqual(
    [metrics.trail!.all.pixels, metrics.trail!.all.over16, metrics.trail!.all.mean],
    [70 * 20, 1, 40],
  )
  assert.deepEqual(metrics.trail!.worst, { frame: 4, mean: 40 })
  assert.equal(cellMetrics({ ...cell, trail: false }, [4, 12], (f) => pictures.get(f)!).trail, null)
})

test('a recovery is read image by image from its window’s start, its floor its own last images’ where no still window holds one', () => {
  const pictures = new Map([
    [10, grey(4, 2, 10)],
    [11, grey(4, 2, 30)],
    [12, block(grey(4, 2, 30), [0, 0, 2, 2], [60, 60, 60])],
    [13, block(grey(4, 2, 30), [0, 0, 2, 2], [60, 60, 60])],
    [14, block(grey(4, 2, 30), [0, 0, 2, 2], [60, 60, 60])],
  ])
  const cell = cellOf({ windows: { recover: [[10, 14]] } })
  const { recover } = cellMetrics(cell, [10, 11, 12, 13, 14], (frame) => pictures.get(frame)!)
  assert.deepEqual(recover, {
    from: 10,
    curve: [
      [11, 1],
      [12, 0.5],
      [13, 0],
      [14, 0],
    ],
    floor: 0,
    settleFrames: 3,
  })
})
