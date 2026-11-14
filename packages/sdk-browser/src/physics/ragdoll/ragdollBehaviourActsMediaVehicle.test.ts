// The acts in a vehicle (`ragdollActs.h` law 17), measured on the test humanoid riding a car of the
// engine's own into a wall (`ragdollScenery.ts`): seated, it rides the run-up in its
// seat, neither fallen nor on its feet, the car's speed reaching it through the seat alone;
// strapped, its chest goes less far forward in the crash than unstrapped and its pelvis stays in
// its seat, and a belt paying out at a weak strength lets its chest go farther than one as made;
// unstrapped, it leaves its seat as the car stops — told by its state —, is thrown out over the
// front, comes down where a body thrown at the car's speed does and its fall's own reflexes take
// it: it braces as it comes down and lies beyond the car. Asked about another seat — another
// body —, a ride takes it anew and a belt lets go of the old one; letting itself down into a seat,
// or held off its feet by its straps, it hangs and never stands. Each row's proof first
// (`MEDIA_VEHICLE_PROOFS`). Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ragdollBehaviour,
  type RagdollBehaviourId,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STAGING } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  centreOf,
  FRONT,
  G,
  HUMANOID,
  made,
  STEP,
  tipOf,
  withPerson,
  type World,
} from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, reader, tuned } from './ragdollBehaviourBody.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { MEDIA_VEHICLE_PROOFS } from './ragdollBehaviourProofsMediaVehicle.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { heard, massCentre } from './ragdollReflexes.fixture.ts'
import type { Ragdoll, RagdollPerformParams } from './ragdollTypes.ts'

prove(MEDIA_VEHICLE_PROOFS)

/** How far ahead along the humanoid's front `a` stands of `b`, m. */
const ahead = (a: { z: number }, b: { z: number }) => (a.z - b.z) * FRONT[2]
/** Frames an act asked before a row's own is held: taken at the first, the car set off at once not
 *  yet past a strap's slack (`belt.slack`) by the third. */
const BEFORE = 3

/** A seat `over` legs over `at`: out of a body's reach, which it never sits in. */
const above = (at: { x: number; y: number; z: number }, over: number) => ({
  x: at.x,
  y: at.y + over * HUMANOID.leg,
  z: at.z,
})

/** The humanoid made on the plain ground and stood a moment, on its feet. */
async function onItsFeet() {
  const world = await ragdollWorld()
  const { ragdoll, model } = made(world, [0, 0, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  world.run(30)
  assert.ok(ragdoll.is('standing'), 'on its feet first')
  return { world, ragdoll, model }
}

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
  const top = Math.max(...speeds)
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

test('ride: asked a seat out of its reach, it leaves its feet to let itself down — hanging while it does, never standing', async () => {
  const { world, ragdoll } = await onItsFeet()
  ragdoll.act('ride', { at: above({ x: 0, y: 0, z: 0 }, 3) })
  for (let f = 0; f < frames(0.5); f++) {
    world.run(1)
    assert.ok(ragdoll.is('hanging') && !ragdoll.is('standing'), `on its feet at frame ${f}`)
  }
})

/** How far its model is carried along `x` in one frame, m — past the module's 1 m teleport —; how
 *  near where it was carried its centre of mass then stands across up, 0.5 s on, m. */
const CARRIED = 3
const STANDS = 0.1

test('belt: strapped to the world, its model carried 3 m at once: its straps are buckled again from there, nothing drags it back', async () => {
  const { world, ragdoll, model } = await onItsFeet()
  ragdoll.act('belt', { at: centreOf(ragdoll, rankOf(ragdoll, 'pelvis')) })
  world.run(BEFORE)
  const target = massCentre(ragdoll)
  target.x += CARRIED
  model.position.x += CARRIED
  world.run(frames(0.5))
  // A strap kept from before would hold its pelvis to the world 3 m behind, at some 50 kN/m.
  const centre = massCentre(ragdoll)
  const off = Math.hypot(centre.x - target.x, centre.z - target.z)
  assert.ok(off <= STANDS, `its centre of mass ${n(off)} m from where it was carried to`)
})

test('belt: strapped to the world at a point on the ground under it, let fall limp, it falls to the ground — its straps hold it from the point, not from where it stood', async () => {
  const { world, ragdoll } = await onItsFeet()
  const pelvis = rankOf(ragdoll, 'pelvis')
  const under = centreOf(ragdoll, pelvis)
  ragdoll.act('belt', { at: { x: under.x, y: 0, z: under.z } })
  world.run(BEFORE)
  ragdoll.fall()
  world.run(frames(2))
  // Strapped where it stood, it would hang in its straps, its pelvis near its standing height.
  const low = centreOf(ragdoll, pelvis).y
  assert.ok(low < 0.4, `its pelvis ${n(low)} m up: its straps let it down to the point`)
})

test('ride: thrown out of a seat it never reached, let go of and at once asked a seat at its pelvis, it takes it anew: seated', async () => {
  const { world, ragdoll } = await onItsFeet()
  ragdoll.act('ride', { at: above({ x: 0, y: 0, z: 0 }, 3) })
  world.run(frames(tuned('ride.sit')) + BEFORE)
  assert.ok(!ragdoll.is('seated'), 'thrown out of the seat it never reached')
  // Let go of, it eases out; asked anew meanwhile, its ride starts from its first stage.
  ragdoll.act('ride', null)
  world.run(1)
  ragdoll.act('ride', { at: centreOf(ragdoll, rankOf(ragdoll, 'pelvis')) })
  world.run(BEFORE)
  assert.ok(ragdoll.is('seated'), 'asked anew a seat where it is, it sits in it')
})

/** The humanoid on its feet seated where its pelvis stands — a stool's seat, nothing about its
 *  arms: a car's seat back, as wide as its sills and up to its shoulders a hand behind its hips,
 *  stands in the back half of every circle its arms can make —, `first` done to it: how far its
 *  right forearm's tip travels about its chest over its next second, m. */
async function handTravel(first?: (ragdoll: Ragdoll) => void) {
  const { world, ragdoll } = await onItsFeet()
  ragdoll.act('ride', { at: centreOf(ragdoll, rankOf(ragdoll, 'pelvis')) })
  world.run(BEFORE)
  assert.ok(ragdoll.is('seated'), 'seated where it stood')
  first?.(ragdoll)
  const [tip, chest] = [rankOf(ragdoll, 'lowerArm', 1), rankOf(ragdoll, 'chest')]
  const about = () => tipOf(ragdoll, tip).sub(centreOf(ragdoll, chest))
  let [travel, was] = [0, about()]
  for (let f = 0; f < frames(1); f++) {
    world.run(1)
    const now = about()
    travel += now.distanceTo(was)
    was = now
  }
  return travel
}

test('ride: seated, asked to circle its arms, it circles them — the seat poses its arms no more', async () => {
  const [circling, still] = [await handTravel((r) => r.act('circleArms')), await handTravel()]
  assert.ok(
    circling > still + 1,
    `its hand went ${n(circling)} m about its chest, ${n(still)} not asked`,
  )
})

/** How much farther from its left thigh its left hand may stand, its right arm circling, than with
 *  none asked, m: on its thigh as seated, by its holds. */
const ON_THIGH = 0.05

/** Row `seatBelt` staged and shown — seated and strapped, the car set off —, `first` done to it:
 *  how far its left hand stands from its left thigh a second on, m. */
async function leftHandOff(first?: (ragdoll: Ragdoll) => void) {
  const { world, ragdoll, object } = await staged(ragdollBehaviour('seatBelt'))
  ragdoll.show('seatBelt', { object })
  first?.(ragdoll)
  world.run(frames(1))
  const [hand, thigh] = [rankOf(ragdoll, 'hand', -1), rankOf(ragdoll, 'thigh', -1)]
  return centreOf(ragdoll, hand).distanceTo(centreOf(ragdoll, thigh))
}

test('ride: seated, asked to circle its right arm alone, its left hand stays on its thigh as the seat poses it', async () => {
  const [circling, still] = [
    await leftHandOff((r) => r.act('circleArms', { side: 1 })),
    await leftHandOff(),
  ]
  assert.ok(
    circling <= still + ON_THIGH,
    `its left hand ${n(circling)} m from its thigh, ${n(still)} with none asked`,
  )
})

test('belt: strapped to the world at its pelvis, thrown out of a seat it never reached, it hangs in its straps — never standing', async () => {
  const { world, ragdoll } = await onItsFeet()
  ragdoll.act('belt', { at: centreOf(ragdoll, rankOf(ragdoll, 'pelvis')) })
  world.run(1)
  ragdoll.act('ride', { at: above({ x: 0, y: 0, z: 0 }, 3) })
  // Not in it within `ride.sit`, it is thrown out: its fall begins anew, its straps holding it up.
  world.run(frames(tuned('ride.sit')) + BEFORE)
  // Before its fall could have landed it (`fall.landTime`).
  for (let f = 0; f < frames(0.15); f++) {
    world.run(1)
    assert.ok(
      ragdoll.is('hanging') && !ragdoll.is('standing'),
      `on its feet at frame ${f} out of its seat`,
    )
  }
})
