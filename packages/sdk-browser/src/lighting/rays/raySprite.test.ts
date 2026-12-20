// A sprite met by the ray query (`rqPage`, the shipped WGSL run as JavaScript): its quad turned to the
// view the ray is cast through, by the rasters' own turn (`SPRITE_WGSL`) — its rotation, its size kept
// on screen or not —; a ray through its quad meets it, one beside it does not, and a ray cast through
// no view meets no sprite.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { RAY_QUERY_WGSL } from './rayQueryWgsl.ts'
import { madeReady } from './rayFrame.fixture.ts'
import {
  RECORD_DRAWABLE,
  RECORD_ROTATION,
  RECORD_SPRITE,
  RECORD_SPRITE_FIXED,
} from './rayRecords.ts'
import { f32Bits } from '../../../../math/src/float/bits.ts'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'

type Hit = { distance: number; lift: number; normal: number[]; found: boolean }

/** The sprite's quad, a unit square about its origin in its plane, as two triangles. */
const QUAD = [
  [
    [-0.5, -0.5, 0],
    [0.5, -0.5, 0],
    [0.5, 0.5, 0],
  ],
  [
    [-0.5, -0.5, 0],
    [0.5, 0.5, 0],
    [-0.5, 0.5, 0],
  ],
]

/** The camera every ray is cast through: 10 units along +x, looking at the sprite at the origin, so
 *  its quad, laid in its own xy plane, stands edge-on to the view until it is turned. */
function view() {
  const camera = new Camera('perspective', { fov: 50 })
  camera.position.set(10, 0, 0)
  camera.lookAt(0, 0, 0)
  camera.updateWorldMatrix(true, false)
  return new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
}

/** What a ray from the camera's plane at `(10, y, z)` along −x meets of the sprite, its record's
 *  flags `flags` and rotation `rotation`; `facing` false, the ray is cast through no view. */
function meet(y: number, z: number, flags: number, rotation = 0, facing = true) {
  // The trace's space has the ray's origin at zero: the view and the placement taken to it.
  const toOrigin = new Matrix4().makeTranslation(10, y, z)
  const seen = new Matrix4().multiplyMatrices(view(), toOrigin).elements
  const place = new Matrix4().makeTranslation(-10, -y, -z).elements
  const record = [1, flags, 0, 6]
  record[RECORD_ROTATION] = f32Bits(rotation)
  const { rqPage } = shaderRun<{ rqPage(...args: unknown[]): Hit }>(RAY_QUERY_WGSL, ['rqPage'], {
    params: { recordWord: 0, liftUnits: 0 },
    query: record,
    rqPlacements: [{ switches: 0 }],
    rqFacing: new Mat(facing ? Array.from(seen) : new Array<number>(16).fill(0)),
    rqPlace: new Mat(Array.from(place)),
    rqSighted: madeReady([0, 0, 0], [-1, 0, 0]),
    deformedOf: () => [0, 0],
    pageHeaderFor: () => ({}),
    pageTriangle: (_info: unknown, _h: unknown, tri: number) => tri,
    pageTrianglePositions: (_info: unknown, _h: unknown, tri: number) => QUAD[tri],
  })
  const none: Hit = { distance: 50, lift: 1, normal: [0, 0, 0], found: false }
  // The placement-space ray, which a sprite does not read: its quad is turned in the world.
  return rqPage(madeReady([0, 0, 0], [0, 0, 1]), 0, 0, 0, 0, 0, none)
}

const SPRITE = RECORD_DRAWABLE | RECORD_SPRITE

test('a ray meets a sprite on its quad turned to its view, and passes beside it', () => {
  const hit = meet(0, 0.3, SPRITE)
  assert.ok(hit.found, 'through its quad, edge-on in its own plane')
  assert.ok(Math.abs(hit.distance - 10) < 1e-5, `10 along: ${hit.distance}`)
  assert.ok(Math.abs(Math.abs(hit.normal[0]!) - 1) < 1e-6, 'its face toward the view')
  assert.ok(meet(0.45, -0.45, SPRITE).found, 'near a corner')
  assert.equal(meet(0, 0.7, SPRITE).found, false, 'beside it')
  assert.equal(meet(0, 0.3, SPRITE, 0, false).found, false, 'cast through no view')
  assert.equal(meet(0, 0.3, RECORD_SPRITE).found, false, 'out of the pool')
})

test('a sprite is met as its rotation turns it, and as large as it keeps itself on screen', () => {
  // Turned an eighth, the square reaches 0.71 along its axes.
  assert.equal(meet(0.6, 0, SPRITE).found, false, 'unturned, 0.6 lies beside it')
  assert.ok(meet(0.6, 0, SPRITE, Math.PI / 4).found, 'turned, its corner reaches it')
  // Kept on screen, its corners are scaled by its view depth, 10: half-width 5.
  assert.equal(meet(0, 3, SPRITE).found, false, 'shrinking with distance, 3 lies beside it')
  assert.ok(meet(0, 3, SPRITE | RECORD_SPRITE_FIXED).found, 'kept on screen, it reaches 3')
})
