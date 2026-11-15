// A vehicle taken out frees all the module made for it — its constraint and controller, its
// wheels' settings and grip curves, its lists, its wheel cast —: vehicles of each kind made,
// driven, tuned to a new wheel cast and taken out, round after round, leave the module's heap
// where the first rounds left it (`jolt_heap_bytes`), whether a vehicle leaves before its body or
// with it.
// Needs the module built with the vehicle sources and `heap.cpp`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import type { Rig } from '../joints/joints.fixture.ts'
import { flatRig, placeVehicle, RELEASED } from './vehicles.fixture.ts'

const KINDS = ['car', 'motorcycle', 'tracked'] as const

/** One round: a vehicle of each kind made 10 m apart, driven, its wheel cast and grip set in
 *  place, driven on, then taken out — its vehicle first, then its body; or, `whole`, its body,
 *  which takes its vehicle with it. */
function round(rig: Rig, whole: boolean) {
  const made = KINDS.map((kind, i) => placeVehicle(rig, kind, {}, [10 * i, 0, 0]))
  rig.run(10)
  for (const { vehicle } of made) vehicle.drive({ ...RELEASED, throttle: 1, steer: 0.5 })
  rig.run(20)
  for (const { vehicle } of made) vehicle.set({ wheelCast: 'sphere', grip: 0.7 })
  rig.run(20)
  if (!whole) {
    for (const { vehicle } of made) rig.driven.delete(vehicle)
    rig.run(2)
  }
  for (const { body } of made) body.removeFromParent()
  rig.run(2)
  for (const { vehicle } of made) rig.driven.delete(vehicle)
}

test('vehicles made, driven, tuned and taken out round after round leave the heap where the first rounds left it', async () => {
  const rig = await flatRig()
  // The rounds that give the module's lists the room they keep.
  for (let r = 0; r < 4; r++) round(rig, r % 2 === 1)
  const warm = rig.jolt.heap()
  const heaps: number[] = []
  for (let r = 0; r < 24; r++) {
    round(rig, r % 2 === 1)
    heaps.push(rig.jolt.heap())
  }
  // A vehicle's constraint alone, kept, is kilobytes; its wheel cast alone, tens of bytes a round.
  const grown = maxOf(heaps) - warm
  assert.ok(grown <= 1024, `${grown} bytes past the ${warm} of the first rounds: ${heaps}`)
})
