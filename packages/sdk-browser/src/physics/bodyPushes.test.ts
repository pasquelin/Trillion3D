// Forces, torques and spins a page gives a body (`applyForce`, `applyTorque`, `angularVelocity`),
// stepped on the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { CUBE_INERTIA, CUBE_MASS, pushRig, rounded } from './bodyPushes.fixture.ts'
import { maxOf, minOf } from '../../../math/src/sequence/lists.ts'

/** A cube pushed by `force` newtons along x for one second of frames `seconds` apart, the clock at
 *  `timeScale`, then left alone a little: its speed, m/s. */
async function speedAfterForce(force: number, seconds: number, timeScale = 1) {
  const rig = await pushRig()
  const cube = rig.cube()
  rig.frame(seconds)
  rig.clock.timeScale = timeScale
  rig.frames(seconds, 1, () => cube.physics!.applyForce({ x: force, y: 0, z: 0 }))
  // A frame owing no step sends its push with the next one: every push lands.
  rig.frames(seconds, 0.1)
  return cube.physics!.velocity.x
}

test('a force held over a second gives force × second of momentum, whatever the frame rate', async () => {
  const kept = 2 * CUBE_MASS
  for (const hz of [30, 60, 144]) {
    const speed = await speedAfterForce(kept, 1 / hz)
    assert.ok(Math.abs(speed - 2) < 1e-3, `${hz} frames a second: ${speed} m/s`)
  }
  const slow = await speedAfterForce(kept, 1 / 60, 0.5)
  assert.ok(Math.abs(slow - 1) < 1e-3, `half the simulated time, half the push: ${slow} m/s`)
})

test('a force through a point off the centre of mass pushes the body and turns it by r × F', async () => {
  const rig = await pushRig()
  const [centred, levered] = [rig.cube(0, 0, 0), rig.cube(5, 0, 0)]
  rig.frame(1 / 60)
  const force = { x: 0, y: 0, z: 600 }
  centred.physics!.applyForce(force)
  levered.physics!.applyForce(force, { x: 6, y: 0, z: 0 })
  rig.frame(1 / 60)
  // 10 N·s along z; 1 m off the centre along x, it turns about y by r × J = (0, −10, 0) N·m·s.
  for (const cube of [centred, levered])
    assert.deepEqual(rounded(cube.physics!.velocity, 4), [0, 0, 10 / CUBE_MASS])
  assert.deepEqual(rounded(centred.physics!.angularVelocity), [0, 0, 0])
  assert.deepEqual(
    rounded(levered.physics!.angularVelocity),
    rounded({ x: 0, y: -10 / CUBE_INERTIA, z: 0 }),
  )
})

test('a torque held over a second spins the body by torque × second over its inertia', async () => {
  for (const hz of [60, 144]) {
    const rig = await pushRig()
    const cube = rig.cube()
    rig.frame(1 / hz)
    rig.frames(1 / hz, 1, () => cube.physics!.applyTorque({ x: 0, y: CUBE_INERTIA, z: 0 }))
    rig.frames(1 / hz, 0.1)
    const spin = cube.physics!.angularVelocity
    assert.ok(Math.abs(spin.y - 1) < 1e-3 && rounded(spin)[0] === 0, `${hz} Hz: ${spin.y} rad/s`)
  }
})

test('a spin written turns the body at that rate, read back after the step; zero stops it', async () => {
  const rig = await pushRig()
  const cube = rig.cube()
  rig.frame(1 / 60)
  assert.deepEqual(rounded(cube.physics!.angularVelocity), [0, 0, 0])
  cube.physics!.angularVelocity.set(0, 2, 0.5)
  rig.frames(1 / 60, 0.5)
  assert.deepEqual(rounded(cube.physics!.angularVelocity), [0, 2, 0.5], 'it keeps it, undamped')
  assert.deepEqual(rounded(cube.physics!.velocity), [0, 0, 0], 'it turns in place')
  // A plane put back on its runway: its spin zeroed with its speed.
  cube.physics!.angularVelocity.set(0, 0, 0)
  rig.frames(1 / 60, 0.25)
  assert.deepEqual(rounded(cube.physics!.angularVelocity), [0, 0, 0])
})

/** Half a metre or half a radian a second given to a cube, each way a page gives it: slow enough
 *  that one step moves it less than Jolt's sleep test lets a body about to sleep move. */
const BLOWS: Record<string, (cube: Mesh) => void> = {
  'an impulse': (cube) => cube.physics!.applyImpulse(0.5 * CUBE_MASS, 0, 0),
  'a velocity': (cube) => cube.physics!.velocity.set(0.5, 0, 0),
  'a force through a point': (cube) =>
    cube.physics!.applyForce({ x: 30 * CUBE_MASS, y: 0, z: 0 }, cube.position),
  'a spin': (cube) => cube.physics!.angularVelocity.set(0, 0.5, 0),
  'a torque': (cube) => cube.physics!.applyTorque({ x: 0, y: 30 * CUBE_INERTIA, z: 0 }),
}

for (const [given, blow] of Object.entries(BLOWS))
  test(`${given} given to a still body in the step it would fall asleep on moves it`, async () => {
    // Jolt sleeps a body that moved little over half a second, whatever its speed at the end of
    // it: twelve cubes, each struck one step later than the last, from before that time to after.
    const rig = await pushRig()
    const cubes = Array.from({ length: 12 }, (_, i) => rig.cube(3 * i))
    rig.frames(1 / 60, 24 / 60)
    for (const cube of cubes) {
      blow(cube)
      rig.frame(1 / 60)
    }
    rig.frames(1 / 60, 1)
    const speeds = cubes.map((cube) => cube.physics!.velocity.x + cube.physics!.angularVelocity.y)
    assert.deepEqual(
      rounded({ x: minOf(speeds), y: maxOf(speeds), z: 0 }),
      [0.5, 0.5, 0],
      `${speeds}`,
    )
    assert.ok(
      cubes.every((cube) => !cube.physics!.asleep),
      'none sleeps, moving',
    )
  })
