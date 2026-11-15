// The acts in a vehicle (`ragdollActs.h` law 17), measured on the test humanoid riding a car of the
// engine's own into a wall (`ragdollScenery.ts`): seated, it rides the run-up in its
// seat, neither fallen nor on its feet, the car's speed reaching it through the seat alone;
// strapped, its chest goes less far forward in the crash than unstrapped and its pelvis stays in
// its seat, and a belt paying out at a weak strength lets its chest go farther than one as made;
// unstrapped, it leaves its seat as the car stops — told by its state —, is thrown out over the
// front, comes down where a body thrown at the car's speed does and its fall's own reflexes take
// it: it braces as it comes down and lies beyond the car. Asked about another seat — another
// body —, a ride takes it anew and a belt lets go of the old one; what it does asked a seat or
// a strap on its feet, and its arms seated, is read in
// `ragdollBehaviourActsMediaVehicleSeat.test.ts`. Each row's proof first (`MEDIA_VEHICLE_PROOFS`).
// Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import {
  ragdollBehaviour,
  type RagdollBehaviourId,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STAGING } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { centreOf, FRONT, G, HUMANOID, STEP, type World } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, reader, tuned } from './ragdollBehaviourBody.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { MEDIA_VEHICLE_PROOFS } from './ragdollBehaviourProofsMediaVehicle.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { BEFORE, above } from './ragdollBehaviourVehicle.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { Ragdoll, RagdollPerformParams } from './ragdollTypes.ts'

prove(MEDIA_VEHICLE_PROOFS)

/** How far ahead along the humanoid's front `a` stands of `b`, m. */
const ahead = (a: { z: number }, b: { z: number }) => (a.z - b.z) * FRONT[2]

/** Row `id` staged — the humanoid seated in its car, the car set off —, `first` done to the body,
 *  shown with `params` — or, `null`, left alone —, run `seconds` (the row's time by default):
 *  each frame, how far its head, chest and pelvis stand ahead of the car's seat point, where its
 *  pelvis's centre and the seat point stand, and whether it is seated, fallen or on its feet; the
 *  car's seat point at its last frame, the frame it was seated no more (-1: never), what it told,
 *  and the ragdoll. */
async function rode(
  id: RagdollBehaviourId,
  params: RagdollPerformParams | null,
  first?: (ragdoll: Ragdoll, car: Mesh, world: World) => void,
  seconds = ragdollBehaviour(id).within,
) {
  const { world, ragdoll, object, id: engine } = await staged(ragdollBehaviour(id))
  assert.ok(object, `${id}: its scene holds its car`)
  const told = heard(ragdoll)
  first?.(ragdoll, object, world)
  if (params) ragdoll.show(id, { ...params, object })
  const run = reader(world, engine, [object])
  const [head, chest] = [rankOf(ragdoll, 'head'), rankOf(ragdoll, 'chest')]
  const seen: { head: number; chest: number; pelvis: number; at: Vector3; seat: Vector3 }[] = []
  let left = -1,
    fallen = false,
    standing = false
  run.run(frames(seconds), (f) => {
    const seat = run.poses[0].position
    const of = (k: number) => ahead(centreOf(ragdoll, k), seat)
    seen.push({
      head: of(head),
      chest: of(chest),
      pelvis: of(0),
      at: centreOf(ragdoll, 0),
      seat: seat.clone(),
    })
    if (left < 0 && !ragdoll.is('seated')) left = f
    fallen ||= ragdoll.is('fallen')
    standing ||= ragdoll.is('standing')
  })
  return { ragdoll, seen, seat: run.poses[0].position.clone(), left, told, fallen, standing }
}

/** The farthest ahead of the seat `of` goes over a showing, m. */
const farthest = (
  seen: Awaited<ReturnType<typeof rode>>['seen'],
  of: 'head' | 'chest' | 'pelvis',
) => seen.reduce((most, s) => Math.max(most, s[of]), -Infinity)

test('ride: seated in its car, it rides the run-up in its seat as the car gathers speed — seated throughout, neither fallen nor on its feet', async () => {
  // Two seconds of its run-up, well before the wall.
  const { left, fallen, standing, seat } = await rode('ejected', null, undefined, 2)
  assert.ok(left < 0, `seated throughout (no more at frame ${left})`)
  assert.ok(!fallen && !standing, 'neither fallen nor standing while it rides')
  // Its seat stood a thigh behind its place as it was staged.
  const went = ahead(seat, { z: RAGDOLL_STAGING.car.thigh.default * HUMANOID.leg })
  assert.ok(went > 1, `the car went ${n(went)} m, the body in its seat`)
})

test('seatBelt: strapped, its chest goes less far forward in the crash than unstrapped and its pelvis stays in its seat, where unstrapped it goes out of it; a belt paying out at a weak strength lets its chest go farther than one as made', async () => {
  // At 20 g what a belt changes is the trunk's travel — the chest held, the hips kept in the seat
  // —; the head and the arms whip on as far as the neck and the joints let them, braced or not.
  const [strapped, loose, weak] = [
    await rode('seatBelt', {}),
    await rode('seatBelt', null),
    await rode('seatBelt', { strength: 0.5 }),
  ]
  const [chest, unheld, paid] = [strapped, loose, weak].map((r) => farthest(r.seen, 'chest'))
  const [pelvis, slid] = [strapped, loose].map((r) => farthest(r.seen, 'pelvis'))
  const seat = tuned('ride.seat') * HUMANOID.leg
  assert.ok(
    chest <= unheld - 0.3,
    `its chest ${n(chest)} m ahead of its seat strapped, ${n(unheld)} m unstrapped`,
  )
  assert.ok(
    pelvis <= seat,
    `its pelvis ${n(pelvis)} m ahead of its seat strapped, its seat ${n(seat)} m`,
  )
  assert.ok(slid > seat, `its pelvis ${n(slid)} m ahead of its seat unstrapped: out of it`)
  assert.ok(
    paid >= chest + 0.1,
    `its chest ${n(paid)} m ahead of its seat, the belt weak; ${n(chest)} m as made`,
  )
  assert.ok(strapped.ragdoll.is('seated'), 'strapped as made, it is in its seat at the end')
})

/** How high over the road its pelvis's centre stands once it has come down on it, m: lying, some
 *  of its radius. */
const DOWN = 0.3

test('ejected: thrown out of its seat as the car stops — its seat’s state falls —, it flies out over the front, comes down where a body thrown at the car’s speed does, braces as it comes down, and lies beyond the car', async (t) => {
  const { ragdoll, seat, left, told, seen } = await rode('ejected', {})
  // The car's speed each frame along its front, m/s, till the wall stops it.
  const speeds = seen.map((s, f) => (f ? ahead(s.seat, seen[f - 1].seat) / STEP : 0))
  const top = maxOf(speeds)
  const stop = speeds.findIndex((v, f) => f > speeds.indexOf(top) && v < top / 2)
  // Going on at the car's speed from where its pelvis stood as the car stopped, h over the road
  // (its top at 0), a body comes down `top · √(2h / g)` on — less what the dashboard and the wall
  // take of it, never more.
  const from = seen[stop].at
  const range = top * Math.sqrt((2 * from.y) / G)
  const down = seen.findIndex((s, f) => f > stop && s.at.y <= DOWN)
  const flew = down < 0 ? Number.NaN : ahead(seen[down].at, from)
  t.diagnostic(
    `the car at ${n(top)} m/s stopped at frame ${stop}, its seat left at ${left}; from ${n(from.y)} m up a body comes down ${n(range)} m on, it came down ${n(flew)} m on at frame ${down}`,
  )
  assert.ok(
    stop > 0 && left >= stop - 1,
    `out of its seat as the car stopped (${stop}), at ${left}`,
  )
  assert.ok(told.includes('braced'), `its fall's reflexes took it: ${told.join(', ')}`)
  assert.ok(
    flew >= range / 2 && flew <= 1.1 * range,
    `it came down ${n(flew)} m on, a body thrown at the car's speed ${n(range)} m`,
  )
  const out = ahead(centreOf(ragdoll, 0), seat)
  const nose = RAGDOLL_STAGING.car.nose.default * HUMANOID.leg
  assert.ok(out > nose, `its pelvis lies ${n(out)} m ahead of its seat, past the car's front`)
  assert.ok(ragdoll.is('fallen') && !ragdoll.is('seated'), 'down, and out of its seat')
})

test('ride: asked about another seat — one out of its reach, then its car again —, it takes each anew: back in its car, it sits in it', async () => {
  // Asked away from its seat, it lets itself down toward the new one rather than being thrown out
  // of the old; asked its car again, it takes it anew, in it at once.
  const away = (ragdoll: Ragdoll, car: Mesh, world: World) => {
    ragdoll.act('ride', { at: above(car.position, 2) })
    world.run(BEFORE)
  }
  const { ragdoll } = await rode('ejected', {}, away, 1)
  assert.ok(ragdoll.is('seated'), 'back in its seat once asked its car again')
})

test('belt: buckled to the world where it sits, then asked about its car, it lets go of the world for its car — the car runs up as far as one it was strapped to at once', async () => {
  const toWorld = (ragdoll: Ragdoll, car: Mesh, world: World) => {
    ragdoll.act('belt', { at: car.position.clone() })
    world.run(BEFORE)
  }
  const wait = (_ragdoll: Ragdoll, _car: Mesh, world: World) => world.run(BEFORE)
  // Two seconds of its run-up, well before the wall: a strap left on the world would hold the car.
  const [moved, strapped] = [
    await rode('seatBelt', {}, toWorld, 2),
    await rode('seatBelt', {}, wait, 2),
  ]
  const lag = ahead(strapped.seat, moved.seat)
  assert.ok(Math.abs(lag) < 0.1, `its car ${n(lag)} m behind one strapped to it at once`)
  assert.ok(moved.ragdoll.is('seated'), 'in its seat throughout the run-up')
})
