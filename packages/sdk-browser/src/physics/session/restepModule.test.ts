// The fixed step written to a running module (`jolt_fixed_step`) leaves it as one made at that
// step, bit for bit: what was made with the old one — the restitution speed, the soft bodies' bend
// floors, a volume's pressure under what its skin holds at the step (`skinHolds`), the vehicles'
// anti-roll bars — is set again for the new one in place, and every body, wheel and engine moves
// on as it moved; a step that is not a finite number of seconds above 0 is refused by the module
// itself, nothing changed. Run on the committed module: the volume's needs it built with its skin's
// hold.
import test from 'node:test'
import assert from 'node:assert/strict'
import { plane, sphere } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { SoftBodyOptions } from '../../../../sdk-core/src/physics/soft/soft.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { flatRig, placeVehicle } from '../vehicle/vehicles.fixture.ts'

/** A car on flat stone, a bouncing cube, a cloth hung by two corners, declared rigid — its bends
 *  held at the stiffest the solver resolves at the step (`floorBends`), floored again from the
 *  command's own at a new one — and a ball of gas at its default pressure, made — their commands
 *  run, no step taken — in a module of fixed step `step`, then set to `now` if given: what they
 *  hold after 120 steps of the car driven hard into a turn. */
async function driven(step: number, now?: number) {
  const rig = await flatRig(step)
  const { body, vehicle } = placeVehicle(rig, 'car')
  const cube = rig.cube(6, 3, 0)
  cube.physics!.restitution = 0.9
  const cloth = new Mesh(plane(1, 1, 6, 6), new Material('meshStandard'))
  cloth.position.set(-6, 3, 0)
  cloth.physics = { type: 'cloth', pins: [0, 6], bend: 0 } as SoftBodyOptions
  rig.scene.add(cloth)
  // At 1/60 its skin holds its default 31 Pa; at 1/30, about 9: held there, made or set so.
  const ball = new Mesh(sphere(1, 32, 16), new Material('meshStandard'))
  ball.position.set(-8, 1.5, 8)
  ball.physics = { type: 'volume' } as SoftBodyOptions
  rig.scene.add(ball)
  rig.run(0)
  rig.jolt.step(rig.writer.take(), 0)
  if (now !== undefined) rig.jolt.restep(now)
  vehicle.drive({ throttle: 1, brake: 0, steer: 0.6, handbrake: false })
  rig.run(120)
  return {
    poses: [body, cube].map((mesh) => [...rig.at(mesh), ...rig.turn(mesh)]),
    drive: [vehicle.speed, vehicle.rpm, vehicle.gear],
    soft: Array.from(rig.jolt.soft()),
  }
}

test('a module set to a new fixed step steps as one made at it, bit for bit', async () => {
  const made = await driven(1 / 120)
  const restepped = await driven(1 / 60, 1 / 120)
  assert.ok(made.soft.length > 0, 'the cloth wrote its vertices')
  assert.deepEqual(restepped, made)
  assert.notDeepEqual(await driven(1 / 60), made, 'the step matters to the scene')
})

// Made at 1/30 a volume's skin held it near 9 Pa; at 1/60 it holds the 31 asked.
for (const [title, from, to] of [
  [
    'a volume set to a coarser step is held to what its skin holds there, as one made at it',
    1 / 60,
    1 / 30,
  ],
  [
    'a volume set to a finer step holds the pressure it asks again, as one made at it',
    1 / 30,
    1 / 60,
  ],
] as const)
  test(title, async () => {
    const made = await driven(to)
    assert.deepEqual(await driven(from, to), made)
  })

test('a fixed step the module cannot take is refused, nothing changed: a fall goes on at its own', async () => {
  /** A cube let fall from 3 m, `wrong` steps written before its first step: where it fell to. */
  const fall = async (wrong: readonly number[]) => {
    const rig = await flatRig()
    const cube = rig.cube(0, 3, 0)
    rig.run(0)
    rig.jolt.step(rig.writer.take(), 0)
    for (const step of wrong)
      assert.throws(
        () => rig.jolt.restep(step),
        (error: unknown) => error instanceof EngineError && error.code === 'PHYSICS_FAILED',
        `${step}`,
      )
    rig.run(30)
    return [...rig.at(cube), ...rig.turn(cube)]
  }
  assert.deepEqual(await fall([0, -1 / 60, NaN, Infinity]), await fall([]))
})
