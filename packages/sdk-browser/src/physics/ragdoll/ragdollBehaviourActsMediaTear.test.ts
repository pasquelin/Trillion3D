// A limb torn off (`ragdollTear.cpp`, `RAGDOLL_TUNING.tear`), measured on the test humanoid: a
// crash's blow on its hand past what a person's wrist stands tears the hand off — told once, by that
// very part —, a body of its own that falls away to the ground while the rest goes on with a hand
// less; asked to grab with that hand, it grips nothing, where its other hand still grips; given
// back to the animation and taken from it again, the hand stays torn; a calf torn off — weak flesh,
// a lighter kick —, it has nothing to stand on: it falls, passive, every part where a body can be;
// one dropped to its knees tears nothing by its landing, and one kneeling from a shot falls on; a
// bullet in the torn hand pushes that hand alone; a head torn off takes its look with it; torn off
// a weightless body, a hand weighs as made and falls while the body floats on; tearing turned off
// forgets the pull its flesh held; a bullet that tears a hand off is clutched at the stump; a hand
// torn off meets the forearm it was jointed to. The row's proof first (`MEDIA_TEAR_PROOFS`).
// Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX } from '../../../../sdk-core/src/physics/layout.ts'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, lowestOf, tipOf, until } from './ragdollBehaviour.fixture.ts'
import { frames, n, rankOf, wayTo } from './ragdollBehaviourBody.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { MEDIA_TEAR_PROOFS } from './ragdollBehaviourProofsMediaTear.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'
import type { Ragdoll, RagdollPartControl } from './ragdollTypes.ts'

prove(MEDIA_TEAR_PROOFS)

/** Seconds the body is left after the row's own to come to rest as it now is. */
const AFTER = 2
/** How far from its wrist a hand torn off has gone, at least, and how near the ground it lies, m. */
const GONE = 0.2
const DOWN = 0.1

/** Whether every part of `ragdoll` stands at finite numbers. */
const finite = (ragdoll: Ragdoll) =>
  ragdoll.parts.every(({ position: p, quaternion: q }) =>
    [p.x, p.y, p.z, q.x, q.y, q.z, q.w].every(Number.isFinite),
  )

/** The humanoid staged as `breakable` shows it, shown, and run its time and `AFTER` more: the
 *  world, the ragdoll and the parts it told torn. */
async function torn() {
  const row = ragdollBehaviour('breakable')
  const { world, ragdoll } = await staged(row)
  const lost: RagdollPartControl[] = []
  ragdoll.on('torn', (part) => lost.push(part))
  ragdoll.show('breakable')
  world.run(frames(row.within + AFTER))
  return { world, ragdoll, lost }
}

test('breakable: the blow tears its right hand off — told once, by that very part —, a body of its own that falls to the ground, and the rest goes on with a hand less: asked to grab with it, it holds nothing; asked with its other hand, it grips', async () => {
  const { world, ragdoll, lost } = await torn()
  const hand = ragdoll.part('hand', 1)
  assert.ok(lost.length === 1 && lost[0] === hand, `told ${lost.length} torn, its right hand first`)
  assert.ok(hand.torn && ragdoll.is('torn'), 'its right hand is torn off')
  const whole = ragdoll.parts.filter((part) => part !== hand)
  assert.ok(
    whole.every((part) => !part.torn),
    'its forearm and all else are its own still',
  )
  const wrist = tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', 1))
  const gone = centreOf(ragdoll, hand.index).distanceTo(wrist)
  assert.ok(gone >= GONE, `its hand ${n(gone)} m from its wrist`)
  const low = lowestOf(ragdoll, hand.index)
  assert.ok(low <= DOWN, `its hand fell to the ground: its lowest ${n(low)} m up`)
  assert.ok(finite(ragdoll), 'every part where a body can be')
  // A hand torn off grips nothing.
  const grab = ragdollBehaviour('grab')
  ragdoll.perform('grab', { hands: 1 })
  assert.ok(!until(world, () => ragdoll.is('gripping'), grab.within), 'no grip with a hand gone')
  ragdoll.perform('grab', { hands: -1 })
  assert.ok(
    until(world, () => ragdoll.is('gripping'), grab.within),
    'its left hand grips',
  )
  assert.ok(finite(ragdoll), 'every part where a body can be')
})

/** A kick across its right shin and a blow across its open right hand from behind, N·s, and flesh
 *  far weaker than a person's, MPa: what its knee and its wrist do not stand. A blow across a limb
 *  pulls its joint by what drags the rest after it, a share of the blow, the struck part turning
 *  at its joint — some 3 N·s of a 15 N·s slap across a hand free at its wrist —: measured, 15 N·s
 *  across the hand and 45 across the shin tear nothing at 0.05 MPa, twice them tear at once. A
 *  kick across its head, N·s. */
const KICK = 90
const SLAP = 30
const FLESH = 0.05
const HEAD_KICK = 45

test('its hand torn off, given back to the animation and taken from it again: the hand stays torn — drawn where it lies, its tear told once', async () => {
  const { world, ragdoll, lost } = await torn()
  const hand = ragdoll.part('hand', 1)
  ragdoll.mode = 'animated'
  world.run(frames(0.5))
  const wrist = tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', 1))
  const gone = centreOf(ragdoll, hand.index).distanceTo(wrist)
  assert.ok(hand.torn, 'animated, its hand is torn still')
  assert.ok(gone >= GONE, `animated, its hand drawn ${n(gone)} m from its wrist: where it lies`)
  ragdoll.mode = 'active'
  world.run(frames(0.5))
  assert.ok(hand.torn, 'taken from the animation again, its hand is torn still')
  assert.ok(lost.length === 1, `its tear told ${lost.length} times`)
})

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

test('shot to its knees on flesh far weaker than a person’s, it kneels, its legs whole: a knee landed on presses its bones together and tears no flesh', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const pelvis = ragdoll.part('pelvis')
  ragdoll.shot(centreOf(ragdoll, pelvis.index), { x: 0, y: 0, z: BULLET }, KNEES, pelvis)
  assert.ok(
    until(world, () => ragdoll.is('kneeling'), 3),
    'it knelt',
  )
  world.run(frames(AFTER))
  // Its arms, held out, swing down at 5 m/s as it drops and are stopped at its shoulders the step
  // its knees land: a pull, which flesh this weak lets go of — not its knees' press.
  const torn = ragdoll.parts
    .filter((part) => part.torn && LEG.has(part.role))
    .map((p) => `${p.role} ${p.side}`)
  assert.deepEqual(torn, [], 'no leg torn by its own landing')
})

test('shot to its knees, a calf torn off under it: it kneels no more and falls on, every part where a body can be', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const pelvis = ragdoll.part('pelvis')
  ragdoll.shot(centreOf(ragdoll, pelvis.index), { x: 0, y: 0, z: BULLET }, KNEES, pelvis)
  assert.ok(
    until(world, () => ragdoll.is('kneeling'), 3),
    'it knelt',
  )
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
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const hand = ragdoll.part('hand', 1)
  ragdoll.hit(centreOf(ragdoll, hand.index), { x: 0, y: 0, z: SLAP }, hand)
  assert.ok(
    until(world, () => hand.torn, 1),
    'its right hand torn off',
  )
  world.run(frames(AFTER))
  assert.ok(ragdoll.is('standing'), 'it stands with a hand less')
  ragdoll.shot(centreOf(ragdoll, hand.index), { x: 0, y: 0, z: BULLET }, KNEES, hand)
  world.run(frames(AFTER))
  assert.ok(
    ragdoll.is('standing') && !ragdoll.is('kneeling'),
    'no shot reaction for a bullet in a part it lost',
  )
  assert.ok(finite(ragdoll), 'every part where a body can be')
})

test('its head torn off as it looks aside, every reflex 0: its look goes with the head — let go of, nothing more runs its reflexes', async () => {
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
  ragdoll.lookAt(null)
  world.run(frames(AFTER))
  const visits = world.jolt.raw.exports.jolt_reflex_visits as () => number
  const before = visits()
  world.run(30)
  // A turn its look kept, with no head to bring it back, would keep its controller running.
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

/** Flesh no slap tears, and flesh a floating body's own stir never tears but the pull a slap left
 *  would, MPa. */
const TOUGH = 100
const THIN = 0.002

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
  ragdoll.tuning = { tear: { strength: THIN } }
  world.run(frames(0.5))
  assert.ok(!hand.torn, 'its hand not torn by a pull it no longer feels')
})

/** A shot that asks a hand on the wound alone; how far from its right wrist its left hand's tip may
 *  end, m, and the seconds past the shot that is read: its arm in, its hand there. */
const CLUTCH = { snap: 0, spin: 0, guts: 0, knees: 0, look: 0, arms: 'wound' } as const
const AT_WRIST = 0.2
const CLUTCHED = 1.2

test('a bullet that tears its right hand off: its left hand clutches the stump — its right wrist —, not the hand flying off', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const hand = ragdoll.part('hand', 1)
  ragdoll.shot(centreOf(ragdoll, hand.index), { x: 0, y: 0, z: SLAP }, CLUTCH, hand)
  world.run(frames(CLUTCHED))
  assert.ok(hand.torn, 'its right hand torn off')
  const tip = tipOf(ragdoll, rankOf(ragdoll, 'hand', -1))
  const wrist = tipOf(ragdoll, rankOf(ragdoll, 'lowerArm', 1))
  const [near, off] = [tip.distanceTo(wrist), tip.distanceTo(centreOf(ragdoll, hand.index))]
  assert.ok(
    near <= AT_WRIST,
    `its left hand ${n(near)} m from its right wrist, ${n(off)} m from the hand torn off`,
  )
})

/** How fast a hand torn off is sent back at its forearm, m/s. */
const BACK = 2

test('a hand torn off meets the forearm it was jointed to as any other body does: sent back at it, weightless, it stops on it — never through it', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('breakable'))
  ragdoll.tuning = { tear: { strength: FLESH } }
  ragdoll.reflexes = { balance: 1 }
  const hand = ragdoll.part('hand', 1)
  const forearm = rankOf(ragdoll, 'lowerArm', 1)
  ragdoll.hit(centreOf(ragdoll, hand.index), { x: 0, y: 0, z: SLAP }, hand)
  assert.ok(
    until(world, () => hand.torn, 1),
    'its right hand torn off',
  )
  world.run(frames(AFTER))
  // From where it lies, straight at its forearm's middle.
  const slot = hand._engine & BODY_INDEX
  const way = centreOf(ragdoll, forearm).sub(centreOf(ragdoll, hand.index)).normalize()
  world.writer.gravityScale(slot, 0)
  world.writer.velocity(slot, way.clone().multiplyScalar(BACK).toArray())
  // How far past its forearm's middle along its way it went, at most.
  let past = -Infinity
  for (let f = 0; f < frames(1); f++) {
    world.run(1)
    past = Math.max(past, centreOf(ragdoll, hand.index).sub(centreOf(ragdoll, forearm)).dot(way))
  }
  assert.ok(past < 0, `its hand ${n(past)} m past its forearm's middle`)
  assert.ok(finite(ragdoll), 'every part where a body can be')
})
