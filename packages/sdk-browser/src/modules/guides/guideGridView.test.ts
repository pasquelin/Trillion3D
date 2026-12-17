// The map from a pixel to the ground grid's plane (`writeGridView`): a view that sees the plane
// edge on, or a plane flattened to nothing, has none, and the grid draws nothing for that image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { GRID_UNIFORM_FLOATS, writeGridView } from './guideGridView.ts'
import { GUIDE_GRID_LOOK, gridLook } from './guideGrid.ts'
import { gridUniform, gridViewProjection, type GridCamera } from './guideGrid.fixture.ts'

const SIZE = [320, 180] as const
const ASLANT: GridCamera = { height: 8, pitch: -22, yaw: 23, fov: 50, x: 3.3, z: -7.1 }

/** Whether the grid is drawn for `camera`, the plane posed by `plane`, and its uniform finite. */
/** The uniform of the grid for `camera` on the plane posed by `plane`. */
function uniformOf(camera: GridCamera, plane = Float64Array.from(IDENTITY_MATRIX4)) {
  const into = new Float32Array(GRID_UNIFORM_FLOATS)
  writeGridView(into, gridViewProjection(camera, SIZE), plane, SIZE, 1, GUIDE_GRID_LOOK, [0, 0])
  return into
}

function drawn(
  camera: GridCamera,
  plane = Float64Array.from(IDENTITY_MATRIX4),
  look = GUIDE_GRID_LOOK,
) {
  const into = new Float32Array(GRID_UNIFORM_FLOATS)
  const shown = writeGridView(into, gridViewProjection(camera, SIZE), plane, SIZE, 1, look, [0, 0])
  if (shown) assert.ok(into.every(Number.isFinite), 'a grid drawn reads finite numbers')
  return shown
}

test('a grid seen edge on, or flattened to nothing, draws nothing for that image', () => {
  assert.equal(drawn(ASLANT), true, 'seen aslant: drawn')
  assert.equal(drawn({ ...ASLANT, height: 0 }), false, 'the eye on the plane: nothing')
  const flat = Float64Array.from(IDENTITY_MATRIX4)
  flat[0] = 0
  assert.equal(drawn(ASLANT, flat), false, 'a plane of no width: nothing')
  flat[0] = 1
  flat[10] = 0
  assert.equal(drawn(ASLANT, flat), false, 'a plane of no depth: nothing')
  const thin = Float64Array.from(IDENTITY_MATRIX4)
  thin[5] = 0
  assert.equal(drawn(ASLANT, thin), true, 'a pose of no height: the plane drawn all the same')
  assert.deepEqual(
    Array.from(uniformOf(ASLANT, thin)),
    Array.from(uniformOf(ASLANT)),
    'as at a height of one',
  )
})

test('a grid at the bounds of its members is drawn, its uniform finite, never hidden', () => {
  for (const extreme of [
    { step: 1e30 },
    { step: 1e-6 },
    { hazeWhole: 1e-3, hazeLeast: 1e-3 },
    { hazeWhole: 1e6, hazeGone: 1e6, hazeLeast: 1e6 },
  ])
    assert.equal(drawn(ASLANT, undefined, gridLook(extreme)), true, JSON.stringify(extreme))
  for (const refused of [
    { step: 1e38 },
    { step: 1e-300 },
    { hazeWhole: 1e-300 },
    { hazeLeast: 1e-300 },
  ])
    assert.throws(() => gridLook(refused), TypeError, `${JSON.stringify(refused)} refused`)
})

test('the laws’ uniform of a camera that cannot see the plane is an error, not a grid unread', () => {
  assert.throws(
    () => gridUniform(GUIDE_GRID_LOOK, { ...ASLANT, height: 0 }, SIZE, 1),
    /no grid drawn/,
  )
  assert.ok(gridUniform(GUIDE_GRID_LOOK, ASLANT, SIZE, 1).every(Number.isFinite))
})
