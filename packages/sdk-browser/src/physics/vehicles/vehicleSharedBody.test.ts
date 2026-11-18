// Vehicles sharing one body (`vehicles.cpp`, `onBody`): the body's own shape and linear damping,
// which a vehicle sets aside while it acts, are given back by the last one to leave it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { vehicle } from '../../../../sdk-core/src/physics/vehicle/vehicle.ts'
import { flatRig, placeVehicle, RELEASED } from './vehicles.fixture.ts'

test('two vehicles on one body: the first to leave gives nothing back, the last the body’s own shape and damping', async () => {
  // Kept by each vehicle, the second read the body as the first had left it — its running gear
  // under it, damped none —: the first to leave gave the body its damping back while the other
  // still drove it, and the last left it on the first's running gear for good.
  const rig = await flatRig()
  const first = placeVehicle(rig, 'car')
  const { body, wheels, machine } = first
  // A body that loses much of its speed by itself: its damping given back, it is held to a crawl.
  body.physics = { mass: machine.mass, damping: { linear: 3 } }
  const second = vehicle.car(body, { wheels })
  rig.driven.add(second)
  rig.run(90)
  for (const car of [first.vehicle, second]) car.drive({ ...RELEASED, throttle: 1 })
  rig.run(120)
  const speed = second.speed
  assert.ok(speed > 3, `both drive it: ${speed} m/s`)
  rig.driven.delete(first.vehicle)
  rig.run(60)
  assert.ok(
    second.speed > speed,
    `the other drives on, undamped: ${second.speed} m/s from ${speed}`,
  )
  second.drive({ ...RELEASED, handbrake: true })
  rig.run(300)
  rig.driven.delete(second)
  rig.run(120)
  // Its own box rests at its half height, 0.25 m; the running gear the vehicles joined to it
  // reached 0.43 m below its centre.
  const y = rig.at(body)[1]
  assert.ok(y < 0.3, `on its own shape: ${y} m`)
})
