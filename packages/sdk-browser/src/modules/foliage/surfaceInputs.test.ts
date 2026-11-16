// The door of the queries a world answers at once of its models' surfaces (`surfaceInputs.ts`):
// every input checked before any surface is read — before the surfaces' family arrived too
// (`sceneMethods.test.ts`) —, and refused by name, never answered `null`: the ray's
// (`INVALID_RAYCAST`), its reach as `world.raycast` reads its own (`INVALID_RAYCAST_REACH`), the
// box's (`INVALID_OVERLAP`); a direction and a turn made unit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { boxQuery, rayQuery } from './surfaceInputs.ts'

const ray = ([x, y, z]: number[], [u, v, w]: number[]) =>
  new Ray(new Vector3(x, y, z), new Vector3(u, v, w))
const centre = { x: 0, y: 0, z: 0 },
  half = { x: 1, y: 1, z: 1 }

test('a ray is refused by name unless its origin is finite and its direction of a finite length above 0', () => {
  const refused = { code: 'INVALID_RAYCAST' }
  assert.throws(() => rayQuery(ray([0, 0, 0], [0, 0, 0])), refused, 'no direction')
  assert.throws(() => rayQuery(ray([0, 0, 0], [0, NaN, 0])), refused)
  assert.throws(() => rayQuery(ray([0, 0, 0], [Infinity, 0, 0])), refused)
  assert.throws(() => rayQuery(ray([NaN, 0, 0], [0, -1, 0])), refused, 'an origin not finite')
  assert.throws(() => rayQuery(undefined as never), refused, 'no ray')
  assert.deepEqual(rayQuery(ray([1, 2, 3], [0, -2, 0])).direction, [0, -1, 0], 'made unit')
})

test('a reach is a distance of 0 or more, as `world.raycast` reads its own; unset, any', () => {
  const along = ray([0, 0, 0], [1, 0, 0])
  for (const reach of [-1, NaN, '5' as unknown as number])
    assert.throws(() => rayQuery(along, { reach }), { code: 'INVALID_RAYCAST_REACH' }, `${reach}`)
  const reaches = [0, 5, Infinity].map((reach) => rayQuery(along, { reach }).reach)
  assert.deepEqual(reaches, [0, 5, Infinity])
  assert.equal(rayQuery(along).reach, Infinity)
})

test('`objects` and `skip` are lists, each call refusing another by its own code', () => {
  const along = ray([0, 0, 0], [1, 0, 0])
  assert.throws(() => rayQuery(along, { objects: {} as never }), { code: 'INVALID_RAYCAST' })
  const box = { center: centre, halfExtents: half }
  assert.throws(() => boxQuery(box, { skip: 'rock' as never }), { code: 'INVALID_OVERLAP' })
  assert.deepEqual(rayQuery(along, { skip: [] }).options, { skip: [] })
})

test('a box is refused by name unless finite, its half extents 0 or more, its turn of a length', () => {
  const refused = { code: 'INVALID_OVERLAP' }
  assert.throws(() => boxQuery({ center: { x: NaN, y: 0, z: 0 }, halfExtents: half }), refused)
  assert.throws(() => boxQuery({ center: centre, halfExtents: { x: -1, y: 1, z: 1 } }), refused)
  assert.throws(() => boxQuery({ center: centre } as never), refused, 'no half extents')
  assert.throws(() => boxQuery({ halfExtents: half } as never), refused, 'no centre')
  const turns = [
    { x: 0, y: 0, z: 0, w: 0 },
    { x: NaN, y: 0, z: 0, w: 1 },
    { x: 0, y: 0, z: 0 },
  ]
  for (const rotation of turns)
    assert.throws(() => boxQuery({ center: centre, halfExtents: half, rotation } as never), refused)
})

test('a turn of any length is the turn of its unit: its axes stay unit', () => {
  // A quarter turn about z at twice its unit's length: its first axis along y, its second along -x.
  const s = Math.SQRT1_2
  const rotation = { x: 0, y: 0, z: 2 * s, w: 2 * s }
  const { axes } = boxQuery({ center: centre, halfExtents: half, rotation }).box
  const unit = [0, 1, 0, -1, 0, 0, 0, 0, 1]
  assert.ok(
    unit.every((value, k) => Math.abs(axes[k] - value) < 1e-12),
    `${Array.from(axes)}`,
  )
})
