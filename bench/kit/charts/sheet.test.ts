// The contact sheet's layout (`sheet.ts`), with no GPU: the images kept within the cap, the stop
// and the five from the one a check reads first, then the last of the motion, then the first ones
// after the stop; a small crop drawn ×2 or ×3 and never shrunk; the tiles twelve a row, the sheet
// within 8192 pixels a side; the crop round the wake, the rows laid top first; the mover's line one
// pixel wide over its live image, the difference eight times over.
import test from 'node:test'
import assert from 'node:assert/strict'
import { composeSheet, cropOf, cropped, keptImages, sheetFit, sheetLayout } from './sheet.ts'

const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, k) => from + k)

// Mutant: `keptImages` keeping the after-stop head only (no tail), red on the cap.
test('a sheet keeps the last eight of the motion, the stop and the images up to forget + 4, thinned past its cap', () => {
  assert.deepEqual(keptImages(100, 6, 36), range(-8, 10))
  assert.deepEqual(keptImages(2, 1, 36), range(-2, 5))
  const capped = keptImages(100, 99, 36)
  assert.equal(capped.length, 36)
  assert.deepEqual(capped.slice(0, 9), range(-8, 0))
  assert.deepEqual(capped.slice(9, 31), range(1, 22))
  assert.deepEqual(capped.slice(31), range(99, 103))
})

// Mutant: the last of the motion served before the tail, red on a sheet of eight — it keeps none
// after the stop.
test('a sheet of few tiles keeps the stop and the image a check reads before the motion', () => {
  const few = keptImages(100, 99, 8)
  assert.ok(few.includes(0) && few.includes(99), `${few}`)
  assert.deepEqual(few, [...range(-2, 0), ...range(99, 103)])
  assert.deepEqual(keptImages(100, 0, 8), range(-3, 4), 'forgotten at once: one stop')
  assert.deepEqual(keptImages(100, 6, 2), [0, 6])
})

// Mutant: the zoom unclamped below 1 (a large crop shrunk), red on the 200 pixels.
test('a small crop is drawn ×2 or ×3 by nearest, a large one at its own pixels', () => {
  assert.equal(sheetFit({ width: 64, height: 40 }, 3).zoom, 3)
  assert.equal(sheetFit({ width: 96, height: 40 }, 3).zoom, 2)
  assert.equal(sheetFit({ width: 200, height: 40 }, 3).zoom, 1)
})

// Mutant: the columns past twelve, red on the width.
test('tiles go twelve a row, their layers stacked, each label above its tile', () => {
  const layout = sheetLayout({ width: 100, height: 50 }, 14, 3)
  assert.deepEqual([layout.width, layout.height], [4 + 12 * 104, 4 + 2 * (14 + 3 * 54)])
  assert.deepEqual(layout.at(13, 2), [4 + 104, 4 + 176 + 14 + 2 * 54])
  assert.deepEqual(layout.label(12), [4, 4 + 176])
})

test('a crop of a large screen holds the sheet within 8192 pixels a side', () => {
  const crop = { width: 2000, height: 1000 }
  const { most } = sheetFit(crop, 3)
  assert.equal(most, 8)
  const layout = sheetLayout(crop, most, 3)
  assert.ok(layout.width <= 8192 && layout.height <= 8192, `${layout.width} × ${layout.height}`)
})

test('the crop holds the wake and a margin, its rows read from the bottom and laid top first', () => {
  const mask = new Uint8Array(20 * 10)
  mask[2 * 20 + 5] = mask[3 * 20 + 7] = 1
  const crop = cropOf(mask, 20, 10, 1)
  assert.deepEqual(crop, { x: 4, y: 1, width: 5, height: 4 })
  const rows = cropped(mask, 20, crop, 1)
  const top = [0, 0, 0, 0, 0],
    third = [0, 0, 0, 1, 0],
    second = [0, 1, 0, 0, 0]
  assert.deepEqual([...rows], [...top, ...third, ...second, ...top])
})

// Mutant: the line drawn on every masked pixel (no inner test), red at the centre.
test('the mover’s line is one pixel wide over the live image, the difference eight times over', () => {
  const crop = { width: 2, height: 2 }
  const grey = (level: number) =>
    Uint8Array.from({ length: 16 }, (_, i) => (i % 4 === 3 ? 255 : level))
  const now = Uint8Array.from([1, 0, 0, 0])
  const tile = { place: 0, marked: false, live: grey(100), reference: grey(90), now }
  const sheet = composeSheet(crop, [tile], 3, new Uint8Array(4))
  const layout = sheetLayout(crop, 1, 3)
  const at = ([x, y]: [number, number], dx: number, dy: number) => [
    ...sheet.rgba.subarray(
      ((y + dy) * sheet.width + x + dx) * 4,
      ((y + dy) * sheet.width + x + dx) * 4 + 3,
    ),
  ]
  assert.equal(layout.zoom, 3)
  assert.deepEqual(at(layout.at(0, 0), 1, 1), [100, 100, 100], 'inside the mover: the live image')
  assert.deepEqual(at(layout.at(0, 0), 0, 0), [255, 212, 0], 'its edge: the line')
  assert.deepEqual(at(layout.at(0, 2), 4, 4), [80, 80, 80], 'the difference ×8')
  assert.deepEqual(at(layout.label(0), 0, 0), [255, 255, 255], 'the label')
})
