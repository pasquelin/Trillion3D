// The visible law's rule (#1618, `judge.ts`) and the reference's coverage (`reference.ts`): an
// object counts as lost only where the reference shows it on 16 pixels and thicker than the cut's
// screen error lets a level shave it, and the reference covers a pixel as the GPU does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LEAST_PIXELS, judgeImages, thicknessNeeded, thicknessOf } from './judge.ts'
import { ownsEdge, referenceIds, type RefView } from './reference.ts'
import type { SceneBox, Vec3 } from './scene.ts'

/** An image `width` wide of `rows` strings, a digit an identifier, `.` the background. */
const image = (...rows: string[]) =>
  Uint16Array.from(rows.join(''), (c) => (c === '.' ? 0 : Number(c)))

test('an object is as thick as the largest square of pixels it covers whole', () => {
  const ids = image('1111111.', '1111111.', '.....22.', '.....22.', '.....22.', '3.......')
  assert.equal(thicknessOf(ids, 8, 1), 2)
  assert.equal(thicknessOf(ids, 8, 2), 2)
  assert.equal(thicknessOf(ids, 8, 3), 1)
  assert.equal(thicknessOf(ids, 8, 4), 0, 'one it does not show')
  assert.equal(thicknessOf(image('111', '111', '111'), 3, 1), 3)
})

test('at a screen error of one pixel an object must cover four pixel centres across for its absence to count', () => {
  // Shaved a pixel on each side it still spans one, which holds a centre wherever it lies.
  assert.equal(thicknessNeeded(1), 4)
  assert.equal(thicknessNeeded(0), 2, 'the source detail: a span a pixel across is owed')
  assert.equal(thicknessNeeded(2), 6)
  assert.equal(thicknessNeeded(0.5), 3)
})

test('an object absent from the engine is missing when thick enough, thin when not', () => {
  const width = 20
  // Object 1: a 4 × 5 block (20 px, 4 thick). Object 2: a one-row sliver of 20 px. Object 3: a
  // 3 × 3 block (9 px): under the pixels counted.
  const reference = new Uint16Array(width * 10)
  for (let y = 0; y < 4; y++) reference.fill(1, y * width, y * width + 5)
  reference.fill(2, 5 * width, 6 * width)
  for (let y = 7; y < 10; y++) reference.fill(3, y * width + 10, y * width + 13)
  const drawn = new Uint16Array(reference.length)
  const judged = judgeImages(reference, drawn, width, 1)
  assert.deepEqual(judged.missing, [{ id: 1, pixels: 20, thickness: 4 }])
  assert.deepEqual(judged.thin, [{ id: 2, pixels: LEAST_PIXELS + 4, thickness: 1 }])
  // Drawn on a single pixel, it is there: the law asks for no exact shape.
  drawn[0] = 1
  assert.deepEqual(judgeImages(reference, drawn, width, 1).missing, [])
  // A block three centres thick is thin at the default error, owed at the source detail; the one-row
  // sliver is thin at both.
  const three = new Uint16Array(width * 3).fill(4)
  const none = new Uint16Array(three.length)
  assert.deepEqual(judgeImages(three, none, width, 1).thin, [{ id: 4, pixels: 60, thickness: 3 }])
  assert.deepEqual(judgeImages(three, none, width, 0).missing, [
    { id: 4, pixels: 60, thickness: 3 },
  ])
  assert.deepEqual(
    judgeImages(reference, new Uint16Array(reference.length), width, 0).thin.map(({ id }) => id),
    [2],
  )
})

test('a pixel centre on an edge is the triangle’s whose edge is a top or a left one', () => {
  // Inside on each edge's positive side, y down: the inside below a level edge going right, to the
  // right of an edge going up.
  assert.equal(ownsEdge([0, 0, 1], [4, 0, 1]), true, 'top')
  assert.equal(ownsEdge([4, 4, 1], [0, 4, 1]), false, 'bottom')
  assert.equal(ownsEdge([0, 4, 1], [0, 0, 1]), true, 'left')
  assert.equal(ownsEdge([4, 0, 1], [4, 4, 1]), false, 'right')
})

/** A view down +z from the origin, `size` square, 90° of field: a unit at depth 1 spans half of it. */
const view = (size: number): RefView => ({
  eye: [0, 0, 0],
  look: [0, 0, 1],
  fov: 90,
  near: 0.1,
  width: size,
  height: size,
})
const box = (id: number, min: Vec3, max: Vec3): SceneBox => ({
  id,
  min,
  max,
  material: 0,
  kind: 'row',
})

test('two boxes meeting on a column of pixel centres share it, neither both nor none', () => {
  // Looking down +z with +y up, +x lies to the left. At depth 1 with a 90° field over 8 px, x =
  // 0.125 falls on the centre of pixel 3 (3.5 px): the two boxes meet there, and the one to its
  // right on screen — whose edge is a left one — takes it.
  const ids = referenceIds(
    // Flat, so that no side face reaches past the line; the one drawn first at the same depth would
    // keep a centre both took.
    [box(2, [0.125, -1, 1], [1, 1, 1]), box(1, [-1, -1, 1], [0.125, 1, 1])],
    view(8),
  )
  assert.deepEqual(Array.from(ids.subarray(4 * 8, 5 * 8)), [2, 2, 2, 1, 1, 1, 1, 1])
})

test('a sliver narrower than a pixel covers the centres it holds and no others', () => {
  // 0.1 px wide about the centre of pixel 3, then about the line between pixels 3 and 4.
  const unit = 2 / 8
  const at = (x: number) => box(1, [x - 0.05 * unit, -1, 1], [x + 0.05 * unit, 1, 1.01])
  const row = (ids: Uint16Array) => Array.from(ids.subarray(4 * 8, 5 * 8))
  assert.deepEqual(row(referenceIds([at(0.5 * unit)], view(8))), [0, 0, 0, 1, 0, 0, 0, 0])
  assert.deepEqual(row(referenceIds([at(0)], view(8))), [0, 0, 0, 0, 0, 0, 0, 0])
})
