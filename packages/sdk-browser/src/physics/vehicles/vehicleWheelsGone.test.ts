// A vehicle whose wheels the page destroyed: let go of, drawn and cleared without touching them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { vehicleRig } from './vehicles.fixture.ts'

test('a vehicle removed after the page destroyed two of its wheels lets go; the others rest', async () => {
  const rig = await vehicleRig('car')
  rig.hold({ throttle: 1 }, 0.5)
  rig.driven.delete(rig.vehicle)
  rig.wheels[0].destroy()
  rig.wheels[3].destroy()
  // The next reconcile lets the vehicle go: no write reaches a destroyed wheel.
  assert.doesNotThrow(() => rig.run(1))
  assert.equal(rig.vehicle._host, null, 'out of the simulation')
  for (const i of [1, 2])
    assert.deepEqual(rig.wheels[i].position.toArray(), rig.placed[i], `wheel ${i} back at rest`)
})

test('a wheel destroyed while its vehicle drives is drawn no more; the others still turn', async () => {
  const rig = await vehicleRig('car')
  rig.wheels[1].destroy()
  const before = rig.wheels[2].quaternion.toArray()
  assert.doesNotThrow(() => rig.hold({ throttle: 1 }, 1))
  assert.ok(rig.vehicle.speed > 1, `it drives on: ${rig.vehicle.speed} m/s`)
  assert.notDeepEqual(rig.wheels[2].quaternion.toArray(), before, 'a live wheel still rolls')
})

test('the vehicles cleared (physics off, the world closed) skip a wheel destroyed meanwhile', async () => {
  const rig = await vehicleRig('car')
  rig.hold({ throttle: 1 }, 0.5)
  rig.wheels[2].destroy()
  assert.doesNotThrow(() => rig.vehicles.clear())
  assert.equal(rig.vehicle._host, null)
  assert.deepEqual(rig.wheels[0].position.toArray(), rig.placed[0])
})

test('a vehicle wanted again after a wheel was destroyed is not made, and the frames go on', async () => {
  const rig = await vehicleRig('car')
  rig.wheels[0].destroy()
  rig.driven.delete(rig.vehicle)
  rig.run(1)
  rig.driven.add(rig.vehicle)
  assert.doesNotThrow(() => rig.run(1))
  assert.equal(rig.vehicle._host, null, 'not made')
})
