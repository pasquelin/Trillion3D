// What a body is made with beyond its shape and matter, as Unreal's `BodyInstance` sets it
// (`maxAngularVelocity`, `centerOfMassOffset`, `inertiaScale`, `startAwake`), stepped on the
// committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PhysicsBodyOptions } from '../../../sdk-core/src/physics/options.ts'
import { CUBE_INERTIA, CUBE_MASS, pushRig } from './bodyPushes.fixture.ts'

/** Three numbers, each to `digits` decimals (no negative zero). */
const rounded = (v: { x: number; y: number; z: number }, digits = 3) =>
  [v.x, v.y, v.z].map((n) => Math.round(n * 10 ** digits) / 10 ** digits + 0)

const FRAME = 1 / 60

test('maxAngularVelocity cuts a faster spin to it each step; left out, ten turns a second', async () => {
  const rig = await pushRig()
  const [held, free] = [rig.cube(0, 0, 0, { maxAngularVelocity: 1 }), rig.cube(5)]
  rig.frame(FRAME)
  held.physics!.angularVelocity.set(0, 5, 0)
  free.physics!.angularVelocity.set(0, 100, 0)
  rig.frames(FRAME, 0.1)
  assert.deepEqual(rounded(held.physics!.angularVelocity), [0, 1, 0])
  assert.deepEqual(rounded(free.physics!.angularVelocity), rounded({ x: 0, y: 20 * Math.PI, z: 0 }))
})

/** The spin a torque of ten `CUBE_INERTIA` N·m about `axis` held one second gives a cube made with
 *  `options`, over the 10 rad/s it gives a plain cube: the plain cube's inertia over its own. Ten,
 *  so that no cube turns slowly enough to fall asleep, which would zero its spin. */
async function spinShare(axis: 'x' | 'y', options: PhysicsBodyOptions) {
  const rig = await pushRig()
  const cube = rig.cube(0, 0, 0, options)
  rig.frame(FRAME)
  const torque = { x: 0, y: 0, z: 0, [axis]: 10 * CUBE_INERTIA }
  rig.frames(FRAME, 1, () => cube.physics!.applyTorque(torque))
  return cube.physics!.angularVelocity[axis] / 10
}

/** Whether `share` is `expected` to a thousandth. */
const near = (share: number, expected: number, what: string) =>
  assert.ok(Math.abs(share - expected) < 1e-3, `${what}: ${share}, not ${expected}`)

test('inertiaScale gives the inertia of the shape stretched by it at the same mass (Chaos ScaleInertia)', async () => {
  // A unit cube stretched twice along x: about y and z its inertia is (4 + 1) / 2 of a cube's, about
  // x a cube's. A plain multiplication of each axis would turn it about y as easily as before.
  const stretched = { inertiaScale: [2, 1, 1] } as const
  near(await spinShare('y', stretched), 1 / 2.5, 'about y')
  near(await spinShare('x', stretched), 1, 'about x')
  near(await spinShare('y', {}), 1, 'a plain cube')
})

test('centerOfMassOffset moves the centre the body turns about, its inertia taken there', async () => {
  const rig = await pushRig()
  const cube = rig.cube(0, 0, 0, { centerOfMassOffset: [1, 0, 0] })
  rig.frame(FRAME)
  // 10 N·s through the cube's middle, 1 m behind its centre of mass along x: it turns about y by
  // r × J, its inertia about y grown by the mass times 1 m², and stays where it is drawn till then.
  assert.deepEqual(rounded(cube.position), [0, 0, 0])
  cube.physics!.applyForce({ x: 0, y: 0, z: 600 }, { x: 0, y: 0, z: 0 })
  rig.frame(FRAME)
  const aboutY = { x: 0, y: 10 / (CUBE_INERTIA + CUBE_MASS), z: 0 }
  assert.deepEqual(rounded(cube.physics!.angularVelocity, 5), rounded(aboutY, 5))
  // The parallel-axis theorem: about the axis along the offset, the inertia is the shape's.
  const offset = { centerOfMassOffset: [1, 0, 0] } as const
  near(await spinShare('x', offset), 1, 'about x')
  near(await spinShare('y', offset), CUBE_INERTIA / (CUBE_INERTIA + CUBE_MASS), 'about y')
})

test('centerOfMassOffset is in the object’s frame before its scale, as the shape’s sizes', async () => {
  const rig = await pushRig()
  const cube = rig.cube(0, 0, 0, { centerOfMassOffset: [0.5, 0, 0] })
  cube.scale.set(2, 2, 2)
  rig.frame(FRAME)
  // The 2 m cube's centre of mass 1 m off along x: the lever above, a 2 m cube's inertia grown.
  cube.physics!.applyForce({ x: 0, y: 0, z: 600 }, { x: 0, y: 0, z: 0 })
  rig.frame(FRAME)
  const inertia = (CUBE_MASS * 8) / 12 + CUBE_MASS
  assert.deepEqual(
    rounded(cube.physics!.angularVelocity, 5),
    rounded({ x: 0, y: 10 / inertia, z: 0 }, 5),
  )
})

test('startAwake: false holds a dynamic body asleep in the air until it is woken', async () => {
  const rig = await pushRig(9.8)
  const [sleeper, faller] = [rig.cube(0, 0, 0, { startAwake: false }), rig.cube(5)]
  rig.frame(FRAME)
  assert.equal(sleeper.physics!.asleep, true, 'asleep from the start')
  assert.equal(faller.physics!.asleep, false)
  // Half a second under 9.8 m/s²: the awake one falls at 4.9 m/s, the asleep one not at all.
  rig.frames(FRAME, 0.5)
  assert.equal(sleeper.physics!.velocity.y, 0)
  assert.ok(faller.physics!.velocity.y < -4, `the awake one falls at ${faller.physics!.velocity.y}`)
  sleeper.physics!.wake()
  rig.frames(FRAME, 0.5)
  assert.equal(sleeper.physics!.asleep, false)
  assert.ok(sleeper.physics!.velocity.y < -4, `woken, it falls: ${sleeper.physics!.velocity.y}`)
})

test('startAwake: false asks the first making alone: made again, a falling body falls on', async () => {
  const rig = await pushRig(9.8)
  const crate = rig.cube(0, 0, 0, { startAwake: false })
  rig.frame(FRAME)
  crate.physics!.wake()
  rig.frames(FRAME, 0.25)
  /** Made again as `remake` does, then a quarter second: whether it still falls. */
  const fallsAfter = (remake: (index: number) => void) => {
    remake(crate.physics!._index)
    rig.frames(FRAME, 0.25)
    return !crate.physics!.asleep && crate.physics!.velocity.y < -1
  }
  // A new scale (`followNode`), then a new mass or parent (removed, made at the next reconcile).
  assert.ok(fallsAfter(rig.bodies.remake), 'rescaled, it falls on')
  assert.ok(fallsAfter(rig.bodies.removeAt), 'made anew for its mass or parent, it falls on')
  // A body the page sets anew is made for the first time: asleep where it asks.
  crate.physics = { type: 'dynamic', startAwake: false }
  rig.frame(FRAME)
  assert.equal(crate.physics!.asleep, true)
})
