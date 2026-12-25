// The work a pane's ray costs in the meshes' fields stage (`compactPaneMeshes`, `traceReflectionMeshes`, `meshesWgsl.ts`), run in JavaScript by
// `shaderRun`. Before, every ray of a pane was traced: a facade of glass gave the trace a ray a pixel, each to read the field of the wall behind
// its pane only to leave it (0.8 ms an image). A ray that leaves every mesh of its cell is told by their boxes alone, and never listed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BAND, meshRayRun, NEAR, toward, type MeshBox } from './meshesRun.fixture.ts'

/** A ray `degrees` off a pane (the plane z = 0) whose cell lists `boxes`, the opaque surface 40 cm behind it. */
const paneRay = (degrees: number, boxes: readonly MeshBox[], told = 0.02) =>
  meshRayRun({
    R: toward(degrees),
    field: BAND,
    meets: Infinity,
    told,
    z: NEAR / 5,
    behind: NEAR / 5.4,
    gap: 0.4,
    layer: 1,
    boxes,
  })
/** The wall behind the pane, its face 40 cm from it: a box of 20 m a side. */
const WALL: MeshBox = { centre: [0, 0, -1040], half: 1000 }
/** A slat 10 cm wide, a metre before the pane. */
const SLAT: MeshBox = { centre: [0, 0, 100], half: 5 }

test('a pane’s ray that leaves the wall behind it is not traced, and reads no field', () => {
  for (const degrees of [5, 20, 45, 70, 90]) {
    const { wanted, fieldReads, stores } = paneRay(degrees, [WALL])
    assert.deepEqual({ wanted, fieldReads, stores }, { wanted: false, fieldReads: 0, stores: [] })
  }
})

test('one that goes to a slat among the meshes of its cell is traced, and reads the slat’s field alone', () => {
  const alone = paneRay(90, [SLAT])
  const both = paneRay(90, [WALL, SLAT])
  assert.ok(alone.wanted && both.wanted)
  assert.ok(alone.fieldReads > 0 && alone.fieldReads <= 16, `${alone.fieldReads} reads`)
  assert.equal(both.fieldReads, alone.fieldReads)
})

test('one a slat stands beside, farther than a voxel of the field, is not traced', () => {
  assert.equal(paneRay(20, [WALL, SLAT]).wanted, false)
})

test('one the screen told past what the cell lists of what stands about the pane is not traced', () => {
  assert.equal(paneRay(90, [SLAT], 1.5).wanted, false)
})

test('a wall the pane stands on, nearer than the field tells, is left to the trace', () => {
  assert.equal(paneRay(45, [{ centre: [0, 0, -1005], half: 1000 }]).wanted, true)
})
