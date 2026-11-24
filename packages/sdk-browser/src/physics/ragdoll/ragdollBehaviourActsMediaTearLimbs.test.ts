// A limb torn off (`ragdollTear.cpp`, `RAGDOLL_TUNING.tear`), measured on the test humanoid: a calf
// torn off — weak flesh, a lighter kick —, it has nothing to stand on: it falls, passive, every
// part where a body can be; one dropped to its knees tears no leg by its landing, and one kneeling
// from a shot falls on; a bullet in the torn hand pushes that hand alone; a head torn off takes its
// look with it; torn off a weightless body, a hand weighs as made and falls while the body floats
// on; tearing turned off forgets the pull its flesh held. The hand's own:
// ragdollBehaviourActsMediaTear.test.ts.
// Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { finite } from './ragdoll.fixture.ts'
import { centreOf, lowestOf, STEP, until } from './ragdollBehaviour.fixture.ts'
import { frames, n, wayTo } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import {
  AFTER,
  DOWN,
  FLESH,
  HEAD_KICK,
  KICK,
  SLAP,
  slappedOff,
} from './ragdollBehaviourActsMediaTear.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'

test('a calf torn off, it has nothing to stand on: it falls and is passive, every part where a body can be', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  const calf = ragdoll.part('calf', 1)
  ragdoll.hit(centreOf(ragdoll, calf.index), { x: -KICK, y: 0, z: 0 }, calf)
  assert.ok(
    until(world, () => ragdoll.is('fallen'), 3),
    'it fell',
  )
  assert.ok(calf.torn && ragdoll.is('passive'), 'its calf torn off, nothing to stand on')
  world.run(frames(AFTER))
  assert.ok(finite(ragdoll), 'every part where a body can be')
})

/** A bullet's push, N·s, and what its shot asks: its knees to give. */
const BULLET = 4
const KNEES = { snap: 0, spin: 0, guts: 0, knees: 1, look: 0, arms: 'none' } as const

/** A leg's parts, what its knees landed on press together. */
const LEG = new Set(['thigh', 'calf', 'foot'])

/** A body on flesh far weaker than a person's, its balance on, shot at its pelvis to its knees
 *  (`KNEES`): kneeling once it knelt. */
async function shotToItsKnees() {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const pelvis = ragdoll.part('pelvis')
  ragdoll.shot(centreOf(ragdoll, pelvis.index), { x: 0, y: 0, z: BULLET }, KNEES, pelvis)
  assert.ok(
    until(world, () => ragdoll.is('kneeling'), 3),
    'it knelt',
  )
  return { world, ragdoll }
}

test('shot to its knees on flesh far weaker than a person’s, it kneels, its legs whole: a knee landed on presses its bones together and tears no flesh', async () => {
  const { world, ragdoll } = await shotToItsKnees()
  world.run(frames(AFTER))
  // Its arms, held out, swing down at 5 m/s as it drops and are stopped at its shoulders the step
  // its knees land: a pull, which flesh this weak lets go of — not its knees' press.
  const torn = ragdoll.parts
    .filter((part) => part.torn && LEG.has(part.role))
    .map((p) => `${p.role} ${p.side}`)
  assert.deepEqual(torn, [], 'no leg torn by its own landing')
})

test('shot to its knees, a calf torn off under it: it kneels no more and falls on, every part where a body can be', async () => {
  const { world, ragdoll } = await shotToItsKnees()
  const calf = ragdoll.part('calf', 1)
  ragdoll.hit(centreOf(ragdoll, calf.index), { x: -KICK, y: 0, z: 0 }, calf)
  assert.ok(
    until(world, () => calf.torn && !ragdoll.is('kneeling'), 1),
    'its calf torn off, it kneels no more',
  )
  world.run(frames(AFTER))
  assert.ok(ragdoll.is('fallen') && finite(ragdoll), 'it fell on, every part where a body can be')
})

test('a bullet in a hand torn off pushes that hand alone: the body takes no shot of it — its knees give not', async () => {
  const { world, ragdoll, hand } = await slappedOff()
  ragdoll.shot(centreOf(ragdoll, hand.index), { x: 0, y: 0, z: BULLET }, KNEES, hand)
  world.run(frames(AFTER))
  assert.ok(
    ragdoll.is('standing') && !ragdoll.is('kneeling'),
    'no shot reaction for a bullet in a part it lost',
  )
  assert.ok(finite(ragdoll), 'every part where a body can be')
})

test('its head torn off as it looks aside, every reflex 0: its look and the turn it reached go with the head, the page asking nothing — nothing more runs its reflexes', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = NO_REFLEXES
  const head = ragdoll.part('head')
  ragdoll.lookAt(centreOf(ragdoll, head.index).add(wayTo(1, 0).multiplyScalar(3)))
  world.run(frames(1))
  ragdoll.hit(centreOf(ragdoll, head.index), { x: -HEAD_KICK, y: 0, z: 0 }, head)
  assert.ok(
    until(world, () => head.torn, 1),
    'its head torn off',
  )
  // Twice the hardest kick that leaves its head on (`HEAD_KICK`): what it tore by the step its head
  // went, its head alone — not an arm at its shoulder, as a kick that leaves its head on tears.
  const torn = ragdoll.parts.filter((part) => part.torn).map((part) => part.role)
  assert.deepEqual(torn, ['head'], 'the kick across its head tore its head alone')
  world.run(frames(AFTER))
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number
  const before = visits()
  world.run(30)
  // Its look, or the turn it reached, kept with no head to bring it back, would keep its
  // controller running.
  assert.ok(visits() === before, `its reflexes ran ${visits() - before} steps for a look it lost`)
})

test('a hand torn off a weightless body is the body’s no more: it falls to the ground as the body floats on', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.act('weightless')
  world.run(frames(0.5))
  assert.ok(ragdoll.is('floating'), 'it floats first')
  const hand = ragdoll.part('hand', 1)
  ragdoll.hit(centreOf(ragdoll, hand.index), { x: 0, y: 0, z: SLAP }, hand)
  assert.ok(
    until(world, () => hand.torn, 1),
    'its right hand torn off',
  )
  world.run(frames(AFTER))
  assert.ok(ragdoll.is('floating'), 'the body floats on')
  const low = lowestOf(ragdoll, hand.index)
  assert.ok(low <= DOWN, `its hand fell to the ground: its lowest ${n(low)} m up`)
})

/** Flesh no slap tears, MPa. */
const TOUGH = 100
/** The share of a slap across a hand its wrist holds the step it lands — what drags the rest after
 *  it: some 6 N·s of 30 (`ragdollBehaviourActsMediaTear.fixture.ts`) —, how many times the pull a
 *  slap left is past the flesh turned on again, and pascals in a megapascal. */
const WRIST = 0.2
const PAST = 3
const PASCALS = 1e6

test('tearing turned off forgets the pull its flesh held: turned on again weaker, a floating body’s slapped hand stays on', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: TOUGH } }
  ragdoll.act('weightless')
  world.run(frames(0.5))
  const hand = ragdoll.part('hand', 1)
  ragdoll.hit(centreOf(ragdoll, hand.index), { x: 0, y: 0, z: SLAP }, hand)
  world.run(2)
  ragdoll.tuning = { tear: { strength: 0 } }
  world.run(frames(AFTER))
  // What its flesh held as it was turned off (`ragdollFracture.cpp` strainJoints): `WRIST` of the
  // slap pulling its wrist the step it landed, read the next step evened over `fracture.time` —
  // that impulse over the time: 120 N. Not forgotten, all but a step's share of it is read the
  // first step on, 80 N; flesh it is `PAST` times past on the hand's section, 0.0069 MPa: 26.7 N.
  // What its hand feels as its flesh is turned on again is the live pull of its spin, which
  // nothing stops on a floating body — no pull remembered: read by the weakest flesh its hand
  // stays on at (a bisection: a joint torn takes all that hangs from it — wrist, elbow or
  // shoulder), told on its hand's section: 16.5 N half a second after tearing was turned off,
  // 8.0 N after the 2 s here, 6.9 to 7.0 N after 6 s, 1.2 N with no slap. This flesh, 26.7 N,
  // stands 3.3 times past that pull, a third of the 80 N a pull not forgotten would read.
  const { time } = ragdoll.tuning.fracture
  const held = ((WRIST * SLAP) / time) * (1 - STEP / time)
  const { radius } = ragdoll.asset.parts[hand.index]
  ragdoll.tuning = { tear: { strength: held / PAST / (Math.PI * radius * radius) / PASCALS } }
  world.run(frames(0.5))
  assert.ok(!hand.torn, 'its hand not torn by a pull it no longer feels')
})
