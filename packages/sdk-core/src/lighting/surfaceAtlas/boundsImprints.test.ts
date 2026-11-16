import test from 'node:test'
import assert from 'node:assert/strict'
import { meshImprintsFromBounds } from './boundsImprints.ts'
import { directionIndex } from './imprintTypes.ts'

const imprints = meshImprintsFromBounds(-1, [-1, -2, -3, 3, 2, 1])

test('a mesh made from bounds has six imprints, one for each direction, and is mostly two-sided', () => {
  assert.equal(imprints.imprints.length, 6)
  assert.deepEqual(
    imprints.imprints.map((imprint) => imprint.direction),
    [0, 1, 2, 3, 4, 5],
  )
  assert.equal(imprints.mostlyTwoSided, true)
  assert.equal(imprints.hlodCell, false)
  assert.deepEqual([...imprints.min], [-1, -2, -3])
  assert.deepEqual([...imprints.max], [3, 2, 1])
})

test('each imprint faces its direction on three distinct axes of the object space, the first crossed with the second the facing one reversed', () => {
  for (const imprint of imprints.imprints) {
    const axes = [imprint.axisX, imprint.axisY, imprint.axisZ].map(directionIndex)
    assert.ok(axes.every((axis) => axis >= 0))
    assert.equal(new Set(axes.map((axis) => axis >> 1)).size, 3)
    assert.equal(directionIndex(imprint.axisZ), imprint.direction)
    const [x, y, z] = [imprint.axisX, imprint.axisY, imprint.axisZ]
    const handed = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]
    assert.deepEqual(
      handed.map((c) => c + 0),
      z.map((c) => -c + 0),
    )
  }
})

test('an imprint is the box along its axes, five centimetres deeper, its centre moved forward by as much', () => {
  // The centre is (1, 0, -1); the half extents (2, 2, 2).
  const up = imprints.imprints[3]
  assert.deepEqual(
    [...up.origin].map((c) => Number(c.toFixed(6))),
    [1, 0.05, -1],
  )
  assert.deepEqual(
    [...up.extent].map((c) => Number(c.toFixed(6))),
    [2, 2, 2.05],
  )
  const wide = meshImprintsFromBounds(-2, [0, 0, 0, 4, 2, 6]).imprints
  // Facing +x: the extents along its own axes are the box's along them, depth last.
  const side = wide[1]
  assert.deepEqual(
    [...side.origin].map((c) => Number(c.toFixed(6))),
    [2.05, 1, 3],
  )
  const along = [side.axisX, side.axisY].map(
    (axis) => Math.abs(axis[1]) * 1 + Math.abs(axis[2]) * 3 + Math.abs(axis[0]) * 2,
  )
  assert.deepEqual([...side.extent].slice(0, 2), along)
  assert.equal(side.extent[2], 2.05)
})
