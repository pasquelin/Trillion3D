// The orbit about a pivot of its own (`pivot`) and its held flight (`gestures.fly`): eye and target turn about the pivot rigidly, the
// target on the line of sight, within the orbit's limits; while the flight's button is held a drag turns the view about the eye and W, S,
// A, D, E, Q move eye and target together, keys the page keeps once it is let go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fixtureDrag, fixtureOrbit } from './controls.fixture.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { rotateByQuaternion } from '../../../../math/src/quaternion/quaternion.ts'

const xyz = (v: { x: number; y: number; z: number }) => [v.x, v.y, v.z]
const distance = (a: number[], b: number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)
/** Where the camera looks, from its orientation. */
const forward = (q: { x: number; y: number; z: number; w: number }) =>
  Array.from(rotateByQuaternion(new Float64Array(3), [q.x, q.y, q.z, q.w], 0, 0, -1))

test('a turn about a pivot turns eye and target rigidly about it, the target ahead on the line of sight', () => {
  const { camera, surface, controls } = fixtureOrbit(10)
  const pivot = new Vector3(5, 1, 0)
  controls.pivot = pivot
  for (const [dx, dy] of [
    [60, 0],
    [0, 40],
    [-25, -30],
  ]) {
    const eye = xyz(camera.position),
      target = xyz(controls.target)
    fixtureDrag(surface, dx, dy)
    const eye2 = xyz(camera.position),
      target2 = xyz(controls.target)
    assert.ok(
      Math.abs(distance(eye2, xyz(pivot)) - distance(eye, xyz(pivot))) < 1e-9,
      'the eye keeps its distance to the pivot',
    )
    assert.ok(
      Math.abs(distance(target2, xyz(pivot)) - distance(target, xyz(pivot))) < 1e-9,
      'so does the target',
    )
    assert.ok(
      Math.abs(distance(eye2, target2) - 10) < 1e-9,
      'and the eye its distance to the target',
    )
    const look = forward(camera.quaternion)
    const toward = target2.map((c, i) => (c - eye2[i]!) / 10)
    assert.ok(
      look.every((c, i) => Math.abs(c - toward[i]!) < 1e-9),
      'the target ahead',
    )
    assert.notDeepEqual(target2, target)
  }
})

test('a pivot at the target turns as no pivot does; the limits hold eye and target together', () => {
  const plain = fixtureOrbit(10),
    pivoted = fixtureOrbit(10)
  pivoted.controls.pivot = new Vector3(0, 0, 0)
  fixtureDrag(plain.surface, 30, 20)
  fixtureDrag(pivoted.surface, 30, 20)
  assert.deepEqual(xyz(pivoted.camera.position), xyz(plain.camera.position))
  const { camera, surface, controls } = fixtureOrbit(10)
  controls.maxPolarAngle = Math.PI / 2
  // Ahead of the target on the line of sight: a turn up would swing the target about it.
  const pivot = new Vector3(0, 0, 4)
  controls.pivot = pivot
  const before = distance(xyz(camera.position), xyz(pivot))
  // A quarter turn up from the horizon, which the limit holds at the horizon.
  fixtureDrag(surface, 0, -100)
  assert.ok(Math.abs(distance(xyz(camera.position), xyz(controls.target)) - 10) < 1e-9)
  assert.ok(
    Math.abs(distance(xyz(camera.position), xyz(pivot)) - before) < 1e-9,
    'held at the horizon, still rigid',
  )
  assert.ok(camera.position.y >= controls.target.y - 1e-9, 'above the target: the polar limit held')
})

test('a held flight turns the view about the eye and moves by its keys, which are the page’s once it is let go', () => {
  const { camera, surface, controls, changes } = fixtureOrbit(10)
  controls.gestures = { fly: [{ button: 2 }] }
  controls.movementSpeed = 2
  const press = { pointerId: 1, button: 2, clientX: 100, clientY: 100 }
  surface.fire('pointerdown', press)
  surface.fire('pointermove', { ...press, clientX: 140 })
  assert.deepEqual(xyz(camera.position), [0, 0, 10], 'the eye stays')
  assert.ok(controls.target.x > 0, 'the view turned right')
  assert.ok(Math.abs(distance(xyz(camera.position), xyz(controls.target)) - 10) < 1e-9)
  let prevented = 0
  const key = (type: string, code: string) =>
    surface.key(type, { code, target: null, preventDefault: () => void prevented++ })
  const emitted = changes()
  key('keydown', 'KeyW')
  assert.equal(prevented, 1)
  assert.ok(changes() > emitted, 'a key pressed asks for a frame')
  const eye = xyz(camera.position),
    look = forward(camera.quaternion)
  controls.update(0.5)
  const moved = xyz(camera.position).map((c, i) => c - eye[i]!)
  assert.ok(
    moved.every((c, i) => Math.abs(c - look[i]!) < 1e-9),
    'one metre forward at 2 m/s for half a second',
  )
  key('keyup', 'KeyW')
  key('keydown', 'KeyE')
  const low = camera.position.y
  controls.update(0.5)
  assert.ok(Math.abs(camera.position.y - low - 1) < 1e-9, 'E rises along the world’s up')
  key('keyup', 'KeyE')
  key('keydown', 'KeyD')
  const side = xyz(camera.position),
    q = camera.quaternion
  const right = Array.from(rotateByQuaternion(new Float64Array(3), [q.x, q.y, q.z, q.w], 1, 0, 0))
  controls.update(0.5)
  const slid = xyz(camera.position).map((c, i) => c - side[i]!)
  assert.ok(
    slid.every((c, i) => Math.abs(c - right[i]!) < 1e-9),
    'D slides along the camera’s right',
  )
  key('keyup', 'KeyD')
  surface.fire('pointerup', press)
  const landed = xyz(camera.position)
  key('keydown', 'KeyW')
  controls.update(1)
  assert.equal(prevented, 3, 'let go, the key is the page’s')
  assert.deepEqual(xyz(camera.position), landed, 'and moves nothing')
})
