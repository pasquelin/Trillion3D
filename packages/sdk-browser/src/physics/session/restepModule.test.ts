// The fixed step written to a running module (`jolt_fixed_step`) leaves it as one made at that
// step, bit for bit: what was made with the old one — the restitution speed, the soft bodies' bend
// floors and held pressure, the vehicles' anti-roll bars — is set again for the new one in place,
// and every body, wheel and engine moves on as it moved. Run on the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { SoftBodyOptions } from '../../../../sdk-core/src/physics/soft/soft.ts'
import { flatRig, placeVehicle } from '../vehicles/vehicles.fixture.ts'

/** A car on flat stone, a bouncing cube and a cloth hung by two corners, made — their commands
 *  run, no step taken — in a module of fixed step `step`, then set to `now` if given: what they
 *  hold after a second of the car driven hard into a turn. */
async function driven(step: number, now?: number) {
  const rig = await flatRig(step)
  const { body, vehicle } = placeVehicle(rig, 'car')
  const cube = rig.cube(6, 3, 0)
  cube.physics!.restitution = 0.9
  const cloth = new Mesh(plane(1, 1, 6, 6), new Material('meshStandard'))
  cloth.position.set(-6, 3, 0)
  cloth.physics = { type: 'cloth', pins: [0, 6] } as SoftBodyOptions
  rig.scene.add(cloth)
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
