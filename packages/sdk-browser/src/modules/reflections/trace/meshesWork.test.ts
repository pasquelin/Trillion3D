// The work a pane's ray costs in the meshes' fields stage (`compactPaneMeshes`, `traceReflectionMeshes`, `meshesWgsl.ts`), run in JavaScript by
// `shaderRun`. Before, every ray of a pane was traced: a facade of glass gave the trace a ray a pixel, each to read the field of the wall behind
// its pane only to leave it (0.8 ms an image). A ray that leaves every mesh of its cell is told by their boxes alone, and never listed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BAND, floatOf, meshRayRun, NEAR, toward, type MeshBox } from './meshesRun.fixture.ts'

/** A ray `degrees` off a pane (the plane z = 0) whose cell lists `boxes`. */
const paneRay = (degrees: number, boxes: readonly MeshBox[], told = 0.02) =>
  meshRayRun({
    R: toward(degrees),
    field: BAND,
    meets: Infinity,
    told,
    z: NEAR / 5,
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

test('one that goes to a slat among the meshes of its cell is traced, through the slat’s surface alone', () => {
  const alone = paneRay(90, [SLAT])
  const both = paneRay(90, [WALL, SLAT])
  // The trace starts at the first mesh the compaction found.
  assert.deepEqual([alone.found, both.found], [1, 2])
  assert.deepEqual([alone.begins.length, both.begins.length], [1, 1])
  // It starts off the slat's box: that box tells it goes there, no field read before the surface's march.
  assert.deepEqual([alone.fieldReads, both.fieldReads], [0, 0])
})

test('one a slat stands beside, farther than a voxel of the field, is not traced', () => {
  assert.equal(paneRay(20, [WALL, SLAT]).wanted, false)
})

test('one the screen told past the trace distance is not traced', () => {
  assert.equal(paneRay(90, [SLAT], 1.85).wanted, false)
})

test('a wall the pane stands on, nearer than the field tells, is left to the trace', () => {
  assert.equal(paneRay(45, [{ centre: [0, 0, -1005], half: 1000 }]).wanted, true)
})

// Mutant: every mesh is told finer than the field (`reflectionPaneFiner`).
test('one that goes to a mesh the global field tells as finely is not traced, and is left to that field where the screen left it', () => {
  // The voxel is 36 cm there: a surface told 10 cm off is a mesh voxel's as coarse, 8 cm a finer one's.
  const slat = (bias: number) => paneRay(90, [{ ...SLAT, bias }])
  assert.deepEqual([slat(8).wanted, slat(8).begins.length], [true, 1])
  const coarse = slat(10)
  assert.deepEqual([coarse.wanted, coarse.begins.length], [false, 0])
  assert.ok(Math.abs(floatOf(coarse.entry[1]!) - 0.02) < 1e-6, `${floatOf(coarse.entry[1]!)}`)
})

// Mutant: the met point looked for in the boxes from the first mesh the compaction found on.
test('one the screen met a surface with in a mesh listed before the first it goes to skimmed past that mesh: its miss stands', () => {
  const coarse = { centre: [0, 0, 100], half: 50, bias: 40 }
  const { entry } = meshRayRun({
    R: toward(90),
    field: BAND,
    meets: Infinity,
    told: 1,
    met: true,
    z: NEAR / 5,
    layer: 1,
    boxes: [coarse, { centre: [0, 0, 165], half: 5 }],
    firstMesh: 1,
  })
  assert.equal(entry[1]! & 1, 0, 'the screen’s mark gone with its point')
})
