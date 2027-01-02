// A mesh a resolution still reads holds the session's first image as its box and its stand-in say
// (`readingHolds`, `veilHoldsBox`): ahead and bare it holds; ahead with a stand-in shown it holds
// only nearer than that stand-in strays by a pixel; beside or behind it never holds. A critical
// one holds wherever it stands, a deferred one never (`loadPriorityOf`).
// Mutant: `standIn(mesh)` left out of `holds`, red: a far mesh under its coarse version held the image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { readingHolds, type MeshStandIn } from './readingHolds.ts'
import { veilHoldsBox, VIEW_CONE_HALF_ANGLE } from '../../geometry/streaming/viewBand.ts'

/** A 1 m crate at `(x, 0, z)`. */
function crate(x: number, z: number) {
  const mesh = new Mesh(box(), new Material('meshStandard'))
  mesh.position.set(x, 0, z)
  mesh.updateMatrixWorld(true)
  return mesh
}

/** The eye at the origin looking along -z, 1000 pixels per radian. */
const view = { eye: [0, 0, 0], axis: [0, 0, -1], cone: VIEW_CONE_HALF_ANGLE, pixelsPerRadian: 1000 }
const holds = (b: ArrayLike<number>, standIn?: number) => veilHoldsBox(view, b, standIn)

test('a mesh ahead holds the first image bare, and under a stand-in only while it is near', () => {
  const near = crate(0, -5),
    far = crate(0, -50)
  // A stand-in 1 cm off strays under a pixel past 10 m.
  const coarse: MeshStandIn = () => 0.01
  assert.equal(readingHolds(new Set([far]), holds), true, 'bare, far ahead')
  assert.equal(readingHolds(new Set([far]), holds, coarse), false, 'far ahead, its stand-in shown')
  assert.equal(
    readingHolds(new Set([near]), holds, coarse),
    true,
    'near ahead, its stand-in strays',
  )
})

test('a mesh whose stand-in strays by nothing holds no first image, however near, nor a critical one', () => {
  const near = crate(0, -5)
  assert.equal(readingHolds(new Set([near]), holds), true, 'bare')
  assert.equal(
    readingHolds(new Set([near]), holds, () => 0),
    false,
  )
  near.loadPriority = 'critical'
  assert.equal(
    readingHolds(new Set([near]), holds, () => 0),
    false,
  )
})

test('a mesh beside or behind the view never holds the first image', () => {
  assert.equal(readingHolds(new Set([crate(0, 50), crate(50, 0)]), holds), false)
})

test('a critical mesh holds the first image wherever it stands; a deferred one never does', () => {
  const behind = crate(0, 50),
    ahead = crate(0, -5)
  behind.loadPriority = 'critical'
  ahead.loadPriority = 'deferred'
  assert.equal(readingHolds(new Set([behind]), holds), true, 'critical, behind the view')
  assert.equal(readingHolds(new Set([ahead]), holds), false, 'deferred, ahead')
})

test('a mesh destroyed while it is read holds nothing, with a view test or none, and is never read', () => {
  const gone = crate(0, -5),
    kept = crate(0, -5)
  gone.destroy()
  assert.equal(readingHolds(new Set([gone]), holds), false, 'ahead, a view test given')
  assert.equal(readingHolds(new Set([gone])), false, 'no view test')
  assert.equal(
    readingHolds(new Set([gone]), undefined, undefined, () => true),
    false,
    'no view test, kept by `only`',
  )
  assert.equal(readingHolds(new Set([gone, kept])), true, 'a live mesh beside it still holds')
  assert.equal(readingHolds(new Set()), true, 'an empty read with no test holds, as before')
})
