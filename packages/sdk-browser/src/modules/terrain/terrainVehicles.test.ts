// A vehicle's wheels pass a height field's holes as every ray does (`WheelRay`, `WheelCylinder`,
// `terrainWheels.cpp`): driven onto a hole, or set down over one, it falls through. Its tyres grip
// by the material of the quads they roll on (`vehicles.cpp` combineFriction).
// Needs the module built with `terrainWheels.cpp` (layout 25) and `combineFriction` (layout 34).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HEIGHT_FIELD_HOLE } from '../../../../sdk-core/src/physics/engine.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { fieldOf } from '../../physics/kit.fixture.ts'
import { jointRig, type Rig } from '../../physics/joints/kit.fixture.ts'
import { placeVehicle, RELEASED } from '../../physics/vehicles/kit.fixture.ts'

/** Flat stone 96 m a side at y 0 about the origin, a hole from x −12 to 12 and z −28 to −8. */
function holedGround(rig: Rig) {
  const holed = (i: number, j: number) => i >= 36 && i < 60 && j >= 20 && j < 40
  const ground = new Mesh(undefined, new Material('meshStandard', { physics: 'stone' }))
  ground.position.set(-48, 0, -48)
  ground.physics = {
    type: 'static',
    shape: fieldOf(
      97,
      () => 0,
      (i, j) => (holed(i, j) ? HEIGHT_FIELD_HOLE : 0),
    ),
  }
  rig.scene.add(ground)
}

test('a car driven onto a hole of the ground falls through it', async () => {
  const rig = await jointRig()
  holedGround(rig)
  const { body, vehicle } = placeVehicle(rig, 'car')
  rig.run(60)
  const resting = rig.at(body)[1]
  assert.ok(resting > 0.3, `it rests on its wheels at ${resting}`)
  vehicle.drive({ ...RELEASED, throttle: 1 })
  rig.run(300)
  const [, y, z] = rig.at(body)
  assert.ok(y < -1, `fell to ${y}, at z ${z}`)
})

test('a tracked vehicle set down over a hole falls through it', async () => {
  const rig = await jointRig()
  holedGround(rig)
  const { body } = placeVehicle(rig, 'tracked', {}, [0, 0, -18])
  rig.run(90)
  const y = rig.at(body)[1]
  assert.ok(y < -1, `fell to ${y}`)
})

/** Flat ground 96 m a side about the origin, every quad of `friction`, the field's body itself of
 *  stone. */
function paintedGround(rig: Rig, friction: number) {
  const ground = new Mesh(undefined, new Material('meshStandard', { physics: 'stone' }))
  ground.position.set(-48, 0, -48)
  const field = fieldOf(
    97,
    () => 0,
    () => 0,
  )
  ground.physics = { type: 'static', shape: { ...field, materials: [{ friction }] } }
  rig.scene.add(ground)
}

test("a car's tyres grip by the quads they roll on, not by the field's own friction", async () => {
  const travelled: number[] = []
  for (const friction of [1, 0.02]) {
    const rig = await jointRig()
    paintedGround(rig, friction)
    const { body, vehicle } = placeVehicle(rig, 'car')
    rig.run(60)
    const start = rig.at(body)[2]
    vehicle.drive({ ...RELEASED, throttle: 1 })
    rig.run(120)
    travelled.push(start - rig.at(body)[2])
  }
  const [grip, ice] = travelled
  // Before the ground's own friction was read, both rolled on the field's stone alike.
  assert.ok(grip > 5, `drives off on grip: ${grip} m in 2 s`)
  assert.ok(ice < grip / 3, `its driven wheels spin on ice: ${ice} m against ${grip} m`)
})
